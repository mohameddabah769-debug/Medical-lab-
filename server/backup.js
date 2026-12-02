const fs = require('fs');
const path = require('path');
const { db, IS_TURSO, BACKUP_DIR, getSetting, setSetting } = require('./db');

async function createDatabaseBackup(label = 'auto') {
  const now = new Date();
  const datePart = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);

  if (IS_TURSO) {
    const fileName = `labcore-backup-${label}-${datePart}.json`;
    const targetPath = path.join(BACKUP_DIR, fileName);
    const snapshot = await exportFullJson();
    fs.writeFileSync(targetPath, JSON.stringify(snapshot, null, 2), 'utf8');
    return { fileName, path: targetPath, createdAt: now.toISOString() };
  }

  const fileName = `labcore-backup-${label}-${datePart}.db`;
  const targetPath = path.join(BACKUP_DIR, fileName);
  const escaped = targetPath.replace(/'/g, "''");
  await db.exec(`VACUUM INTO '${escaped}'`);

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
  const runIfDue = async () => {
    const today = new Date().toISOString().slice(0, 10);
    const lastBackup = await getSetting('lastAutoBackupDate');
    if (lastBackup !== today) {
      try {
        await createDatabaseBackup('auto');
        await setSetting('lastAutoBackupDate', today);
        console.log(`[Backup] Automatic daily backup created for ${today}`);
      } catch (err) {
        console.error('[Backup] Daily backup failed:', err.message);
      }
    }
  };

  runIfDue();
  setInterval(runIfDue, 6 * 60 * 60 * 1000);
}

async function exportFullJson() {
  const versionRow = await db.get("SELECT value FROM schema_meta WHERE key = 'data_version'");
  const settingsRows = await db.all('SELECT key, value FROM lab_settings');
  const settings = {};
  for (const r of settingsRows) {
    try { settings[r.key] = JSON.parse(r.value); } catch { settings[r.key] = r.value; }
  }

  const users = await db.all('SELECT id, name, username, role_id, phone, email, status, custom_permissions, joined_date, created_at FROM users');
  const allParams = await db.all('SELECT * FROM test_parameters ORDER BY sort_order');
  const allRanges = await db.all('SELECT * FROM reference_ranges');
  const testRows = await db.all('SELECT * FROM test_catalog');

  return {
    exportVersion: versionRow ? versionRow.value : '2.0.0',
    exportedAt: new Date().toISOString(),
    app: 'LabCore Pro LIS',
    labProfile: settings.labProfile || {},
    settings,
    roles: (await db.all('SELECT * FROM roles')).map(r => ({ ...r, permissions: JSON.parse(r.permissions) })),
    users,
    tests: testRows.map(t => ({
      ...t,
      choice_options: t.choice_options ? JSON.parse(t.choice_options) : null,
      parameters: allParams.filter(p => p.test_id === t.id),
      reference_ranges: allRanges.filter(r => r.test_id === t.id)
    })),
    packages: (await db.all('SELECT * FROM packages')).map(p => ({ ...p, test_ids: JSON.parse(p.test_ids) })),
    contracts: await db.all('SELECT * FROM contracts'),
    doctors: await db.all('SELECT * FROM doctors'),
    patients: await db.all('SELECT * FROM patients'),
    orders: (await db.all('SELECT * FROM orders')).map(o => ({
      ...o,
      requested_items: JSON.parse(o.requested_items),
      tests_requested: JSON.parse(o.tests_requested)
    })),
    order_results: await db.all('SELECT * FROM order_results'),
    samples: await db.all('SELECT * FROM samples'),
    payments: await db.all('SELECT * FROM payments'),
    expenses: await db.all('SELECT * FROM expenses'),
    reagents: await db.all('SELECT * FROM reagents'),
    qc_logs: await db.all('SELECT * FROM qc_logs')
  };
}

module.exports = {
  createDatabaseBackup,
  scheduleDailyBackup,
  exportFullJson
};
