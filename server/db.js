const fs = require('fs');
const path = require('path');
const { createClient } = require('@libsql/client');

const DATA_DIR = path.join(__dirname, '..', 'data');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'labcore.db');
const IS_TURSO = Boolean(process.env.TURSO_DATABASE_URL);
const client = IS_TURSO
  ? createClient({
      url: process.env.TURSO_DATABASE_URL,
      authToken: process.env.TURSO_AUTH_TOKEN
    })
  : createClient({
      url: `file:${DB_PATH}`
    });

function normalizeArgs(args) {
  if (args.length === 1 && Array.isArray(args[0])) return args[0];
  return args.map(a => (a === undefined ? null : a));
}

function wrapExecutor(execObj) {
  return {
    async get(sql, ...args) {
      const r = await execObj.execute({ sql, args: normalizeArgs(args) });
      return r.rows[0];
    },
    async all(sql, ...args) {
      const r = await execObj.execute({ sql, args: normalizeArgs(args) });
      return r.rows;
    },
    async run(sql, ...args) {
      const r = await execObj.execute({ sql, args: normalizeArgs(args) });
      return { changes: r.rowsAffected, lastInsertRowid: r.lastInsertRowid };
    }
  };
}

const db = {
  ...wrapExecutor(client),
  IS_TURSO,
  client,
  async exec(sql) {
    return client.executeMultiple(sql);
  },
  async transaction(fn) {
    const tx = await client.transaction('write');
    try {
      const res = await fn(wrapExecutor(tx));
      await tx.commit();
      return res;
    } catch (err) {
      try { await tx.rollback(); } catch (_) {}
      throw err;
    }
  }
};

async function initSchema() {
  if (!IS_TURSO) {
    await db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  } else {
    await db.exec('PRAGMA foreign_keys = ON;');
  }
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lab_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS roles (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      color TEXT DEFAULT '#0284c7',
      permissions TEXT NOT NULL -- JSON array of action permissions
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role_id TEXT NOT NULL,
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active', -- active | disabled
      custom_permissions TEXT DEFAULT NULL, -- JSON array or null
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT DEFAULT NULL,
      must_change_password INTEGER NOT NULL DEFAULT 0,
      joined_date TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_activity_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      ip TEXT DEFAULT '',
      user_agent TEXT DEFAULT '',
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS test_catalog (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      category TEXT NOT NULL,
      tube TEXT NOT NULL DEFAULT 'Serum (أنبوبة حمراء/صفراء)',
      price REAL NOT NULL DEFAULT 0,
      result_type TEXT NOT NULL DEFAULT 'numeric', -- numeric | choice | text | culture
      choice_options TEXT DEFAULT NULL, -- JSON array
      normal_choice TEXT DEFAULT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_calculated INTEGER NOT NULL DEFAULT 0,
      formula_key TEXT DEFAULT NULL,
      reagent_id TEXT DEFAULT NULL,
      reagent_qty REAL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS test_parameters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      test_id TEXT NOT NULL,
      param_key TEXT NOT NULL,
      name TEXT NOT NULL,
      unit TEXT DEFAULT '',
      min_val REAL DEFAULT NULL,
      max_val REAL DEFAULT NULL,
      female_min REAL DEFAULT NULL,
      female_max REAL DEFAULT NULL,
      plausible_min REAL DEFAULT NULL,
      plausible_max REAL DEFAULT NULL,
      critical_low REAL DEFAULT NULL,
      critical_high REAL DEFAULT NULL,
      precision_digits INTEGER DEFAULT 1,
      sort_order INTEGER DEFAULT 0,
      FOREIGN KEY (test_id) REFERENCES test_catalog(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS reference_ranges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      test_id TEXT NOT NULL,
      param_key TEXT NOT NULL,
      gender TEXT NOT NULL DEFAULT 'any', -- any | male | female
      age_from REAL DEFAULT NULL,
      age_to REAL DEFAULT NULL,
      age_unit TEXT NOT NULL DEFAULT 'years', -- days | months | years
      pregnancy TEXT NOT NULL DEFAULT 'any', -- any | yes
      analyzer TEXT DEFAULT NULL,
      low_val REAL DEFAULT NULL,
      high_val REAL DEFAULT NULL,
      FOREIGN KEY (test_id) REFERENCES test_catalog(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS packages (
      id TEXT PRIMARY KEY,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL DEFAULT '',
      description TEXT DEFAULT '',
      price REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      test_ids TEXT NOT NULL -- JSON array
    );

    CREATE TABLE IF NOT EXISTS contracts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      discount_percent REAL NOT NULL DEFAULT 0,
      patient_share_percent REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS doctors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      specialty TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      commission_percent REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS patients (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      age REAL NOT NULL DEFAULT 0,
      age_unit TEXT NOT NULL DEFAULT 'years',
      birth_date TEXT DEFAULT NULL,
      gender TEXT NOT NULL, -- male | female
      phone TEXT DEFAULT '',
      is_pregnant INTEGER NOT NULL DEFAULT 0,
      doctor_id TEXT DEFAULT NULL,
      doctor_name TEXT DEFAULT '',
      contract_id TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      barcode TEXT UNIQUE NOT NULL,
      patient_id TEXT NOT NULL,
      requested_items TEXT NOT NULL, -- JSON array of test/package IDs
      tests_requested TEXT NOT NULL, -- JSON array of expanded test IDs
      discount_type TEXT NOT NULL DEFAULT 'fixed', -- fixed | percent
      discount_value REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      home_collection INTEGER NOT NULL DEFAULT 0,
      home_address TEXT DEFAULT '',
      home_area TEXT DEFAULT '',
      home_time TEXT DEFAULT '',
      home_fee REAL NOT NULL DEFAULT 0,
      collector_id TEXT DEFAULT NULL,
      home_status TEXT DEFAULT NULL,
      referred_by_doctor_id TEXT DEFAULT NULL,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      status TEXT NOT NULL DEFAULT 'pending', -- pending | completed | validated | cancelled
      cancel_reason TEXT DEFAULT NULL,
      doctor_notes TEXT DEFAULT '',
      validated_at TEXT DEFAULT NULL,
      validated_by TEXT DEFAULT NULL,
      verification_hash TEXT DEFAULT NULL,
      price_snapshot TEXT DEFAULT NULL, -- JSON: أسعار العناصر وقت الحجز حتى لا تتأثر الزيارات القديمة بتغيير الأسعار
      created_by TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT DEFAULT NULL,
      FOREIGN KEY (patient_id) REFERENCES patients(id)
    );

    CREATE TABLE IF NOT EXISTS order_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT NOT NULL,
      test_id TEXT NOT NULL,
      param_key TEXT NOT NULL,
      value TEXT DEFAULT '',
      is_not_performed INTEGER NOT NULL DEFAULT 0,
      not_performed_reason TEXT DEFAULT '',
      is_manual_override INTEGER NOT NULL DEFAULT 0,
      critical_notified_to TEXT DEFAULT NULL,
      critical_notified_at TEXT DEFAULT NULL,
      entered_by TEXT DEFAULT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(order_id, test_id, param_key),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS samples (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      tube_type TEXT NOT NULL,
      barcode TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL DEFAULT 'awaiting_collection',
      reject_reason TEXT DEFAULT '',
      collected_by TEXT DEFAULT NULL,
      collected_at TEXT DEFAULT NULL,
      received_by TEXT DEFAULT NULL,
      received_at TEXT DEFAULT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'payment', -- payment | refund
      amount REAL NOT NULL DEFAULT 0,
      tendered_amount REAL DEFAULT NULL,
      change_amount REAL NOT NULL DEFAULT 0,
      method TEXT NOT NULL DEFAULT 'cash',
      reason TEXT DEFAULT '',
      created_by TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      amount REAL NOT NULL,
      date TEXT NOT NULL,
      notes TEXT DEFAULT '',
      created_by TEXT DEFAULT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS day_closes (
      id TEXT PRIMARY KEY,
      close_date TEXT NOT NULL,
      shift_name TEXT DEFAULT 'اليوم الكامل',
      total_collections REAL NOT NULL DEFAULT 0,
      total_expenses REAL NOT NULL DEFAULT 0,
      total_refunds REAL NOT NULL DEFAULT 0,
      expected_cash REAL NOT NULL DEFAULT 0,
      counted_cash REAL NOT NULL DEFAULT 0,
      difference REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'closed',
      closed_by TEXT DEFAULT NULL,
      closed_at TEXT NOT NULL,
      reopened_by TEXT DEFAULT NULL,
      reopened_at TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS reagents (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT 'test',
      quantity REAL NOT NULL DEFAULT 0,
      reorder_level REAL NOT NULL DEFAULT 10,
      expiry_date TEXT DEFAULT NULL,
      supplier TEXT DEFAULT '',
      linked_test_id TEXT DEFAULT NULL,
      consume_per_test REAL NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reagent_deductions (
      order_id TEXT NOT NULL,
      test_id TEXT NOT NULL,
      reagent_id TEXT NOT NULL,
      qty REAL NOT NULL DEFAULT 1,
      deducted_at TEXT NOT NULL,
      PRIMARY KEY (order_id, test_id, reagent_id)
    );

    CREATE TABLE IF NOT EXISTS qc_logs (
      id TEXT PRIMARY KEY,
      test_id TEXT NOT NULL,
      param_key TEXT NOT NULL,
      control_name TEXT NOT NULL,
      control_date TEXT NOT NULL,
      value REAL NOT NULL,
      mean REAL NOT NULL,
      sd REAL NOT NULL,
      created_by TEXT DEFAULT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS analyzer_mappings (
      id TEXT PRIMARY KEY,
      device_name TEXT NOT NULL,
      mapping_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT DEFAULT NULL,
      user_name TEXT DEFAULT 'النظام',
      action_type TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT DEFAULT '',
      old_value TEXT DEFAULT NULL,
      new_value TEXT DEFAULT NULL,
      reason TEXT DEFAULT NULL,
      ip TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);

  await db.run("INSERT OR IGNORE INTO schema_meta (key, value) VALUES ('data_version', '2.0.0')");

  // تعيين القيم الحرجة القياسية الافتراضية (لمراجعة طبيب المعمل) إن لم تكن محددة مسبقاً
  const criticalDefaults = [
    { key: 'fbs', low: 45, high: 450 },
    { key: 'k', low: 2.5, high: 6.5 },
    { key: 'na', low: 120, high: 160 },
    { key: 'ca', low: 6.0, high: 13.0 },
    { key: 'hb', low: 7.0, high: 20.0 },
    { key: 'plt', low: 30, high: 1000 },
    { key: 'wbc', low: 1.5, high: 30.0 },
    { key: 'inr', low: null, high: 5.0 },
    { key: 'creat', low: null, high: 7.0 }
  ];
  for (const c of criticalDefaults) {
    await db.run('UPDATE test_parameters SET critical_low = ?, critical_high = ? WHERE LOWER(param_key) = ? AND critical_low IS NULL AND critical_high IS NULL', c.low, c.high, c.key);
  }

  // ترحيل المدى المرجعي المتعدد حسب العمر والنوع والحمل (مثل الهيموجلوبين للأطفال والبالغين والحوامل)
  const hasCbc = await db.get("SELECT id FROM test_catalog WHERE id = 'test-cbc'");
  const hasCbcHb = await db.get("SELECT 1 FROM test_parameters WHERE test_id = 'test-cbc' AND param_key = 'hb'");
  const rrRow = await db.get('SELECT COUNT(*) AS c FROM reference_ranges');
  if (hasCbc && hasCbcHb && (rrRow?.c || 0) === 0) {
    const rrSql = `
      INSERT INTO reference_ranges (test_id, param_key, gender, age_from, age_to, age_unit, pregnancy, analyzer, low_val, high_val)
      VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
    `;
    // هيموجلوبين: طفل (1-12 سنة) 11.0-13.5، ذكر بالغ 13.0-17.5، أنثى بالغة 12.0-15.5، أنثى حامل 11.0-14.0
    await db.run(rrSql, 'test-cbc', 'hb', 'any', 1, 12, 'years', 'any', 11.0, 13.5);
    await db.run(rrSql, 'test-cbc', 'hb', 'male', 13, 120, 'years', 'any', 13.0, 17.5);
    await db.run(rrSql, 'test-cbc', 'hb', 'female', 13, 120, 'years', 'any', 12.0, 15.5);
    await db.run(rrSql, 'test-cbc', 'hb', 'female', 13, 60, 'years', 'yes', 11.0, 14.0);
  }

  // إضافة أو تحديث تحليل مزرعة وحساسية (Culture & Sensitivity)
  const hasCulture = await db.get("SELECT id, result_type FROM test_catalog WHERE id = 'test-urine-culture'");
  if (!hasCulture) {
    await db.run(`
      INSERT INTO test_catalog (id, code, name_ar, name_en, category, price, tube, result_type, normal_choice, choice_options, is_active, created_at)
      VALUES ('test-urine-culture', 'UCULT', 'مزرعة بول وحساسية', 'Urine Culture & Sensitivity', 'ميكروبيولوجي', 280, 'كوب معقم (Sterile Cup)', 'culture', '', '[]', 1, ?)
    `, new Date().toISOString());
    await db.run(`
      INSERT INTO test_parameters (test_id, param_key, name, unit, sort_order)
      VALUES ('test-urine-culture', 'culture_report', 'Culture & Sensitivity', '', 1)
    `);
  } else if (hasCulture.result_type !== 'culture') {
    await db.run("UPDATE test_catalog SET result_type = 'culture' WHERE id = 'test-urine-culture'");
    await db.run("DELETE FROM test_parameters WHERE test_id = 'test-urine-culture'");
    await db.run(`
      INSERT INTO test_parameters (test_id, param_key, name, unit, sort_order)
      VALUES ('test-urine-culture', 'culture_report', 'Culture & Sensitivity', '', 1)
    `);
  }

  // ترقية أعمدة جدول المستلزمات والصلاحيات الجديدة
  try { await db.exec("ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0"); } catch (_) {}
  try { await db.exec("ALTER TABLE orders ADD COLUMN price_snapshot TEXT DEFAULT NULL"); } catch (_) {}
  try { await db.exec("ALTER TABLE reagents ADD COLUMN linked_test_id TEXT DEFAULT NULL"); } catch (_) {}
  try { await db.exec("ALTER TABLE reagents ADD COLUMN consume_per_test REAL NOT NULL DEFAULT 1"); } catch (_) {}

  const addPermToRole = async (roleId, newPerms) => {
    const r = await db.get('SELECT permissions FROM roles WHERE id = ?', roleId);
    if (!r) return;
    const arr = JSON.parse(r.permissions || '[]');
    let changed = false;
    for (const p of newPerms) {
      if (!arr.includes(p)) { arr.push(p); changed = true; }
    }
    if (changed) await db.run('UPDATE roles SET permissions = ? WHERE id = ?', JSON.stringify(arr), roleId);
  };
  await addPermToRole('director', ['view_reagents', 'manage_reagents', 'manage_home_collection', 'view_qc', 'manage_qc', 'manage_day_close']);
  await addPermToRole('technician', ['view_reagents', 'manage_reagents', 'view_qc', 'manage_qc']);
  await addPermToRole('reception', ['manage_home_collection']);
  await addPermToRole('accountant', ['manage_day_close']);
}

const ready = initSchema();

async function getSetting(key, defaultValue = null) {
  const row = await db.get('SELECT value FROM lab_settings WHERE key = ?', key);
  if (!row) return defaultValue;
  try {
    return JSON.parse(row.value);
  } catch {
    return row.value;
  }
}

async function setSetting(key, value) {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  await db.run('INSERT OR REPLACE INTO lab_settings (key, value) VALUES (?, ?)', key, serialized);
}

async function logAudit({ userId = null, userName = 'النظام', actionType, entityType, entityId = '', oldValue = null, newValue = null, reason = null, ip = '' }) {
  await db.run(`
    INSERT INTO audit_log (user_id, user_name, action_type, entity_type, entity_id, old_value, new_value, reason, ip, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
    userId,
    userName,
    actionType,
    entityType,
    String(entityId || ''),
    oldValue !== null && oldValue !== undefined ? JSON.stringify(oldValue) : null,
    newValue !== null && newValue !== undefined ? JSON.stringify(newValue) : null,
    reason || null,
    ip || '',
    new Date().toISOString()
  );
}

module.exports = {
  db,
  ready,
  IS_TURSO,
  DB_PATH,
  DATA_DIR,
  BACKUP_DIR,
  getSetting,
  setSetting,
  logAudit
};
