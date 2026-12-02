const fs = require('fs');
const path = require('path');
const { db, BACKUP_DIR, getSetting } = require('./db');

function createDatabaseBackup(label = 'auto') {
  const now = new Date();
  const datePart = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const fileName = `labcore-backup-${label}-${datePart}.db`;
  const targetPath = path.join(BACKUP_DIR, fileName);

  // SQLite atomic online backup via VACUUM INTO
  const escaped = targetPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);

  // الاحتفاظ بآخر 30 نسخة تلقائية فقط لتوفير المساحة
  const files = fs.readdirSync(BACKUP_DIR)
    .filter(f => f.startsWith('labcore-backup-auto-') && f.endsWith('.db'))
    .sort()
    .reverse();
  for (const old of files.slice(30)) {
    try { fs.unlinkSync(path.join(BACKUP_DIR, old)); } catch {}
  }

  return { fileName, path: targetPath, createdAt: now.toISOString() };
}

function scheduleDailyBackup() {
  const runIfDue = () => {
    const today = new Date().toISOString().slice(0, 10);
    const lastBackup = getSetting('lastAutoBackupDate');
    if (lastBackup !== today) {
      try {
        createDatabaseBackup('auto');
        const { setSetting } = require('./db');
        setSetting('lastAutoBackupDate', today);
        console.log(`[Backup] Automatic daily backup created for ${today}`);
      } catch (err) {
        console.error('[Backup] Daily backup failed:', err.message);
      }
    }
  };

  runIfDue();
  // فحص كل 6 ساعات
  setInterval(runIfDue, 6 * 60 * 60 * 1000);
}

function exportFullJson() {
  const versionRow = db.prepare("SELECT value FROM schema_meta WHERE key = 'data_version'").get();
  const settingsRows = db.prepare('SELECT key, value FROM lab_settings').all();
  const settings = {};
  for (const r of settingsRows) {
    try { settings[r.key] = JSON.parse(r.value); } catch { settings[r.key] = r.value; }
  }

  // لا يتم تصدير كلمات المرور المشفرة أو النصية أبداً في ملف التصدير العام أو نصدر فقط البيانات الآمنة
  const users = db.prepare('SELECT id, name, username, role_id, phone, email, status, custom_permissions, joined_date, created_at FROM users').all();

  return {
    exportVersion: versionRow ? versionRow.value : '2.0.0',
    exportedAt: new Date().toISOString(),
    app: 'LabCore Pro LIS',
    labProfile: settings.labProfile || {},
    settings,
    roles: db.prepare('SELECT * FROM roles').all().map(r => ({ ...r, permissions: JSON.parse(r.permissions) })),
    users,
    tests: db.prepare('SELECT * FROM test_catalog').all().map(t => ({
      ...t,
      choice_options: t.choice_options ? JSON.parse(t.choice_options) : null,
      parameters: db.prepare('SELECT * FROM test_parameters WHERE test_id = ? ORDER BY sort_order').all(t.id),
      reference_ranges: db.prepare('SELECT * FROM reference_ranges WHERE test_id = ?').all(t.id)
    })),
    packages: db.prepare('SELECT * FROM packages').all().map(p => ({ ...p, test_ids: JSON.parse(p.test_ids) })),
    contracts: db.prepare('SELECT * FROM contracts').all(),
    doctors: db.prepare('SELECT * FROM doctors').all(),
    patients: db.prepare('SELECT * FROM patients').all(),
    orders: db.prepare('SELECT * FROM orders').all().map(o => ({
      ...o,
      requested_items: JSON.parse(o.requested_items),
      tests_requested: JSON.parse(o.tests_requested)
    })),
    order_results: db.prepare('SELECT * FROM order_results').all(),
    samples: db.prepare('SELECT * FROM samples').all(),
    payments: db.prepare('SELECT * FROM payments').all(),
    expenses: db.prepare('SELECT * FROM expenses').all(),
    reagents: db.prepare('SELECT * FROM reagents').all(),
    qc_logs: db.prepare('SELECT * FROM qc_logs').all()
  };
}

module.exports = {
  createDatabaseBackup,
  scheduleDailyBackup,
  exportFullJson
};
