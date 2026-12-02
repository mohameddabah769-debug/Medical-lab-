const fs = require('fs');
const path = require('path');
const vm = require('vm');
const bcrypt = require('bcryptjs');
const { db, getSetting, setSetting } = require('./db');

// خريطة الصلاحيات على مستوى العملية (Action-level RBAC)
const ACTION_PERMISSIONS = {
  director: [
    'view_dashboard', 'view_dashboard_finances', 'view_manager_reports',
    'view_reception', 'create_order', 'edit_order', 'cancel_order', 'collect_payment', 'refund_payment',
    'view_patients', 'edit_patient',
    'view_samples', 'manage_samples',
    'view_catalog', 'manage_catalog',
    'view_results', 'enter_results', 'approve_results', 'unapprove_results',
    'view_medical_report', 'print_report',
    'view_finance', 'add_expense', 'manage_contracts', 'close_day', 'reopen_day',
    'view_reagents', 'manage_reagents', 'manage_home_collection',
    'view_qc', 'manage_qc', 'import_analyzer',
    'view_settings', 'manage_settings', 'export_data', 'import_data', 'reset_data',
    'view_staff', 'manage_staff', 'view_audit'
  ],
  technician: [
    'view_dashboard', 'view_samples', 'manage_samples',
    'view_catalog', 'view_results', 'enter_results',
    'view_medical_report', 'view_reagents', 'view_qc', 'manage_qc', 'import_analyzer'
  ],
  receptionist: [
    'view_dashboard', 'view_reception', 'create_order', 'edit_order', 'collect_payment',
    'view_patients', 'edit_patient', 'view_samples', 'view_medical_report', 'print_report',
    'manage_home_collection'
  ],
  accountant: [
    'view_dashboard', 'view_dashboard_finances',
    'view_reception', 'collect_payment', 'refund_payment',
    'view_finance', 'add_expense', 'manage_contracts', 'close_day'
  ]
};

function loadLegacySeedData() {
  const seedPath = path.join(__dirname, '..', 'js', 'seedData.js');
  if (!fs.existsSync(seedPath)) return null;
  const code = fs.readFileSync(seedPath, 'utf8');
  const ctx = { window: {} };
  vm.runInNewContext(code, ctx);
  return ctx.window.SEED_DATA || null;
}

async function seedDatabaseIfEmpty() {
  const userRow = await db.get('SELECT COUNT(*) AS cnt FROM users');
  const testRow = await db.get('SELECT COUNT(*) AS cnt FROM test_catalog');
  const userCount = userRow?.cnt || 0;
  const testCount = testRow?.cnt || 0;

  if (userCount > 0 && testCount > 0) return;

  const legacy = loadLegacySeedData();
  const now = new Date().toISOString();

  await db.transaction(async (tx) => {
    const getS = async (k) => {
      const r = await tx.get('SELECT value FROM lab_settings WHERE key = ?', k);
      if (!r) return null;
      try { return JSON.parse(r.value); } catch { return r.value; }
    };
    const setS = async (k, v) => {
      await tx.run('INSERT OR REPLACE INTO lab_settings (key, value) VALUES (?, ?)', k, typeof v === 'string' ? v : JSON.stringify(v));
    };

    // 1. Lab settings
    if (!(await getS('labProfile'))) {
      const profile = legacy ? legacy.labProfile : {
        nameAr: 'معمل سيرم للتحاليل الطبية',
        nameEn: 'Serum Medical Laboratory',
        licenseNo: 'MOH-EG-2024-9142',
        directorName: 'أ.د أحمد المراغي',
        directorTitle: 'أستاذ ورئيس قسم الباثولوجيا الإكلينيكية والطب المخبري',
        phone: '01061615225',
        address: 'نجع حمادي - شارع حسني مبارك',
        email: 'serum.lab@gmail.com',
        footerNotice: 'النتائج معتمدة إلكترونياً ومطابقة لمعايير الجودة.'
      };
      await setS('labProfile', profile);
    }
    if ((await getS('inactivityTimeoutMinutes')) === null) await setS('inactivityTimeoutMinutes', 30);
    if ((await getS('maxDiscountPercent')) === null) await setS('maxDiscountPercent', 25);
    if ((await getS('ptNormalMean')) === null) await setS('ptNormalMean', 12.0);
    if ((await getS('ptIsi')) === null) await setS('ptIsi', 1.1);

    // 2. Roles
    const roleTitles = {
      director: { title: 'مدير المختبر / الطبيب الاستشاري', color: '#0284c7' },
      technician: { title: 'أخصائي تحاليل / فني معمل', color: '#059669' },
      receptionist: { title: 'مسؤول استقبال وخدمة عملاء', color: '#d97706' },
      accountant: { title: 'محاسب ومسؤول الخزينة', color: '#7c3aed' }
    };
    for (const [roleId, perms] of Object.entries(ACTION_PERMISSIONS)) {
      await tx.run('INSERT OR IGNORE INTO roles (id, title, color, permissions) VALUES (?, ?, ?, ?)',
        roleId, roleTitles[roleId].title, roleTitles[roleId].color, JSON.stringify(perms));
    }

    // 3. Users (hashed passwords with bcrypt)
    if (userCount === 0) {
      const staffList = (legacy && legacy.staff) ? legacy.staff : [
        { id: 'STAFF-101', name: 'أ.د أحمد المراغي', username: 'dr_ahmed', password: 'admin123', role: 'director', phone: '01061615225', email: 'serum.lab@gmail.com', joinedDate: '2024-01-15' }
      ];
      for (const s of staffList) {
        const hash = bcrypt.hashSync(s.password || 'admin123', 10);
        await tx.run(`
          INSERT INTO users (id, name, username, password_hash, role_id, phone, email, status, joined_date, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
        `, s.id, s.name, s.username, hash, s.role, s.phone || '', s.email || '', s.joinedDate || now.slice(0, 10), now);
      }
    }

    // 4. Test Catalog (52 tests) + Parameters
    if (testCount === 0 && legacy && Array.isArray(legacy.tests)) {
      const choiceCodes = new Set(['URINE', 'STOOL', 'HCV', 'HBSAG', 'PREG', 'HPYLORI', 'BLOOD_GRP', 'WIDAL', 'BRUCELLA', 'RF', 'CRP', 'ASOT']);

      for (const t of legacy.tests) {
        const isChoice = choiceCodes.has((t.code || '').toUpperCase()) ||
          (t.parameters && t.parameters.some(p => p.min === undefined && p.max === undefined));
        const rType = isChoice ? 'choice' : 'numeric';
        const cOpts = isChoice ? JSON.stringify(['سلبي', 'إيجابي', 'أثر', '+1', '+2', '+3']) : null;
        const nChoice = isChoice ? 'سلبي' : null;

        await tx.run(`
          INSERT OR IGNORE INTO test_catalog (id, code, name_ar, name_en, category, tube, price, result_type, choice_options, normal_choice, is_active, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
        `, t.id, t.code, t.nameAr, t.nameEn || t.code, t.category || 'عام', t.tube || 'Serum', Number(t.price) || 0, rType, cOpts, nChoice, now);

        if (Array.isArray(t.parameters)) {
          for (let idx = 0; idx < t.parameters.length; idx++) {
            const p = t.parameters[idx];
            await tx.run(`
              INSERT INTO test_parameters (test_id, param_key, name, unit, min_val, max_val, female_min, female_max, precision_digits, sort_order)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `,
              t.id, p.key, p.name, p.unit || '',
              p.min !== undefined ? p.min : null,
              p.max !== undefined ? p.max : null,
              p.femaleMin !== undefined ? p.femaleMin : null,
              p.femaleMax !== undefined ? p.femaleMax : null,
              p.precision !== undefined ? p.precision : 1,
              idx
            );
          }
        }
      }
    }

    // 5. Packages (6 packages)
    const pkgRow = await tx.get('SELECT COUNT(*) AS cnt FROM packages');
    if ((pkgRow?.cnt || 0) === 0 && legacy && Array.isArray(legacy.packages)) {
      for (const p of legacy.packages) {
        await tx.run('INSERT OR IGNORE INTO packages (id, name_ar, name_en, description, price, active, test_ids) VALUES (?, ?, ?, ?, ?, ?, ?)',
          p.id, p.nameAr, p.nameEn || '', p.description || '', Number(p.price) || 0, p.active === false ? 0 : 1, JSON.stringify(p.testIds || []));
      }
    }

    // 6. Contracts
    const contRow = await tx.get('SELECT COUNT(*) AS cnt FROM contracts');
    if ((contRow?.cnt || 0) === 0 && legacy && Array.isArray(legacy.contracts)) {
      for (const c of legacy.contracts) {
        await tx.run('INSERT OR IGNORE INTO contracts (id, name, discount_percent, patient_share_percent, active) VALUES (?, ?, ?, ?, 1)',
          c.id, c.name, Number(c.discountPercent) || 0, Number(c.patientSharePercent) || 0);
      }
    }
  });
}

module.exports = {
  ACTION_PERMISSIONS,
  seedDatabaseIfEmpty
};
