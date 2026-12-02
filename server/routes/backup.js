const fs = require('fs');
const path = require('path');
const express = require('express');
const bcrypt = require('bcryptjs');
const { db, BACKUP_DIR, setSetting, logAudit } = require('../db');
const { authenticateToken, requirePermission } = require('../middleware/auth');
const { createDatabaseBackup, exportFullJson } = require('../backup');

const router = express.Router();

/**
 * التحقق من صحة ملف النسخة الاحتياطية (يدعم النظام القديم localStorage JSON والنظام الجديد v2)
 */
function parseAndValidateBackupPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, error: 'صيغة الملف غير صالحة: يجب أن يكون ملف JSON يحتوي على كائن بيانات.' };
  }

  const hasTests = Array.isArray(payload.tests);
  const hasPatients = Array.isArray(payload.patients);
  const hasOrders = Array.isArray(payload.orders);

  if (!hasTests || !hasPatients || !hasOrders) {
    return {
      valid: false,
      error: 'ملف النسخة الاحتياطية ناقص أو غير مكتمل (يجب أن يحتوي على قوائم التحاليل والمرضى والطلبات).'
    };
  }

  const usersList = Array.isArray(payload.users)
    ? payload.users
    : (Array.isArray(payload.staff) ? payload.staff : []);

  if (usersList.length === 0) {
    return {
      valid: false,
      error: 'ملف النسخة مرفوض: لا يحتوي على أي مستخدمين أو مدير للنظام، مما سيؤدي لقفل النظام.'
    };
  }

  const hasDirector = usersList.some(u => (u.role_id || u.role) === 'director' && (u.status || 'active') === 'active');
  if (!hasDirector) {
    return {
      valid: false,
      error: 'ملف النسخة مرفوض: يجب أن يحتوي على حساب مدير نشط واحد على الأقل.'
    };
  }

  // حساب عدد النتائج
  let resultsCount = 0;
  if (Array.isArray(payload.order_results)) {
    resultsCount = payload.order_results.length;
  } else {
    for (const o of payload.orders) {
      if (o.results && typeof o.results === 'object') {
        for (const tKey of Object.keys(o.results)) {
          const params = o.results[tKey];
          if (params && typeof params === 'object') {
            resultsCount += Object.keys(params).length;
          }
        }
      }
    }
  }

  return {
    valid: true,
    isLegacyFormat: !Array.isArray(payload.users) && Array.isArray(payload.staff),
    counts: {
      tests: payload.tests.length,
      packages: Array.isArray(payload.packages) ? payload.packages.length : 0,
      contracts: Array.isArray(payload.contracts) ? payload.contracts.length : 0,
      patients: payload.patients.length,
      orders: payload.orders.length,
      results: resultsCount,
      expenses: Array.isArray(payload.expenses) ? payload.expenses.length : 0,
      users: usersList.length
    }
  };
}

// GET /api/backup/export
router.get('/export', authenticateToken, requirePermission('export_data', 'تصدير نسخة احتياطية'), (req, res) => {
  const data = exportFullJson();
  const dateStr = new Date().toISOString().slice(0, 10);
  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'DATA_EXPORTED',
    entityType: 'backup',
    entityId: `labcore-backup-${dateStr}.json`,
    ip: req.clientIp
  });
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="labcore-backup-${dateStr}.json"`);
  res.send(JSON.stringify(data, null, 2));
});

// POST /api/backup/snapshot
router.post('/snapshot', authenticateToken, requirePermission('export_data', 'إنشاء نسخة احتياطية لقاعدة البيانات'), (req, res) => {
  const info = createDatabaseBackup('manual');
  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'DB_SNAPSHOT_CREATED',
    entityType: 'backup',
    entityId: info.fileName,
    ip: req.clientIp
  });
  res.json({ success: true, backup: info });
});

// GET /api/backup/list
router.get('/list', authenticateToken, requirePermission('export_data', 'عرض النسخ الاحتياطية'), (req, res) => {
  const files = fs.readdirSync(BACKUP_DIR)
    .filter(f => f.endsWith('.db'))
    .map(f => {
      const stat = fs.statSync(path.join(BACKUP_DIR, f));
      return { fileName: f, sizeBytes: stat.size, createdAt: stat.mtime.toISOString() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ backups: files });
});

// POST /api/backup/import/preview
router.post('/import/preview', authenticateToken, requirePermission('import_data', 'معاينة استيراد بيانات'), (req, res) => {
  const check = parseAndValidateBackupPayload(req.body);
  if (!check.valid) {
    return res.status(400).json({ error: check.error });
  }
  res.json({
    valid: true,
    isLegacyFormat: check.isLegacyFormat,
    counts: check.counts,
    currentCounts: {
      patients: db.prepare('SELECT COUNT(*) AS c FROM patients').get().c,
      orders: db.prepare('SELECT COUNT(*) AS c FROM orders').get().c,
      tests: db.prepare('SELECT COUNT(*) AS c FROM test_catalog').get().c,
      users: db.prepare('SELECT COUNT(*) AS c FROM users').get().c
    }
  });
});

// POST /api/backup/import/confirm
router.post('/import/confirm', authenticateToken, requirePermission('import_data', 'استيراد واستعادة البيانات'), (req, res) => {
  const { payload, confirmText } = req.body || {};
  if (String(confirmText || '').trim() !== 'تأكيد الاستيراد') {
    return res.status(400).json({ error: 'يرجى كتابة عبارة "تأكيد الاستيراد" للمتابعة.' });
  }

  const check = parseAndValidateBackupPayload(payload);
  if (!check.valid) {
    return res.status(400).json({ error: check.error });
  }

  // أخذ نسخة أمان تلقائية قبل الاستيراد
  try { createDatabaseBackup('pre-import'); } catch {}

  const now = new Date().toISOString();
  // حفظ كلمات المرور الحالية للمستخدمين المتطابقين إذا كان ملف الاستيراد الجديد بدون كلمات مرور
  const existingHashes = {};
  for (const row of db.prepare('SELECT id, username, password_hash FROM users').all()) {
    existingHashes[row.id] = row.password_hash;
    existingHashes[row.username] = row.password_hash;
  }

  db.exec('BEGIN');
  try {
    db.exec(`
      DELETE FROM order_results;
      DELETE FROM samples;
      DELETE FROM payments;
      DELETE FROM orders;
      DELETE FROM patients;
      DELETE FROM expenses;
      DELETE FROM packages;
      DELETE FROM reference_ranges;
      DELETE FROM test_parameters;
      DELETE FROM test_catalog;
      DELETE FROM contracts;
      DELETE FROM doctors;
      DELETE FROM reagents;
      DELETE FROM qc_logs;
    `);

    // 1. Settings & labProfile
    if (payload.labProfile) {
      setSetting('labProfile', payload.labProfile);
    }
    if (payload.settings && typeof payload.settings === 'object') {
      for (const [k, v] of Object.entries(payload.settings)) {
        setSetting(k, v);
      }
    }

    // 2. Contracts
    const insertCont = db.prepare('INSERT OR REPLACE INTO contracts (id, name, discount_percent, patient_share_percent, active) VALUES (?, ?, ?, ?, ?)');
    for (const c of (payload.contracts || [])) {
      insertCont.run(c.id, c.name, Number(c.discountPercent ?? c.discount_percent) || 0, Number(c.patientSharePercent ?? c.patient_share_percent) || 0, c.active === 0 ? 0 : 1);
    }

    // 3. Tests + Parameters
    const insertTest = db.prepare(`
      INSERT OR REPLACE INTO test_catalog (id, code, name_ar, name_en, category, tube, price, result_type, choice_options, normal_choice, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertParam = db.prepare(`
      INSERT INTO test_parameters (test_id, param_key, name, unit, min_val, max_val, female_min, female_max, plausible_min, plausible_max, critical_low, critical_high, precision_digits, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const choiceCodes = new Set(['URINE', 'STOOL', 'HCV', 'HBSAG', 'PREG', 'HPYLORI', 'BLOOD_GRP', 'WIDAL', 'BRUCELLA', 'RF', 'CRP', 'ASOT']);

    for (const t of payload.tests) {
      const code = String(t.code || t.id).trim().toUpperCase();
      const isChoice = t.result_type === 'choice' || choiceCodes.has(code);
      const rType = t.result_type || (isChoice ? 'choice' : 'numeric');
      const cOpts = t.choice_options ? (typeof t.choice_options === 'string' ? t.choice_options : JSON.stringify(t.choice_options)) : (isChoice ? JSON.stringify(['سلبي', 'إيجابي', 'أثر', '+1', '+2', '+3']) : null);
      const nChoice = t.normal_choice || (isChoice ? 'سلبي' : null);

      insertTest.run(
        t.id, code, t.nameAr || t.name_ar || code, t.nameEn || t.name_en || code,
        t.category || 'عام', t.tube || 'Serum', Number(t.price) || 0,
        rType, cOpts, nChoice, t.is_active === 0 ? 0 : 1, t.created_at || now
      );

      if (Array.isArray(t.parameters)) {
        t.parameters.forEach((p, idx) => {
          insertParam.run(
            t.id, p.key || p.param_key, p.name, p.unit || '',
            p.min ?? p.min_val ?? null, p.max ?? p.max_val ?? null,
            p.femaleMin ?? p.female_min ?? null, p.femaleMax ?? p.female_max ?? null,
            p.plausible_min ?? null, p.plausible_max ?? null,
            p.critical_low ?? null, p.critical_high ?? null,
            p.precision ?? p.precision_digits ?? 1, p.sort_order ?? idx
          );
        });
      }
    }

    // 4. Packages
    const insertPkg = db.prepare('INSERT OR REPLACE INTO packages (id, name_ar, name_en, description, price, active, test_ids) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const p of (payload.packages || [])) {
      insertPkg.run(
        p.id, p.nameAr || p.name_ar, p.nameEn || p.name_en || '',
        p.description || '', Number(p.price) || 0, p.active === false || p.active === 0 ? 0 : 1,
        JSON.stringify(p.testIds || p.test_ids || [])
      );
    }

    // 5. Patients
    const insertPat = db.prepare(`
      INSERT OR REPLACE INTO patients (id, name, age, age_unit, birth_date, gender, phone, is_pregnant, doctor_name, contract_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const pat of payload.patients) {
      insertPat.run(
        pat.id, pat.name || 'غير محدد', Number(pat.age) || 0, pat.age_unit || 'years',
        pat.birth_date || null, pat.gender || 'male', pat.phone || '',
        pat.is_pregnant ? 1 : 0, pat.doctor || pat.doctor_name || '', pat.contractId ?? pat.contract_id ?? null,
        pat.createdAt || pat.created_at || now
      );
    }

    // 6. Orders, Results & Payments
    const insertOrder = db.prepare(`
      INSERT OR REPLACE INTO orders (
        id, barcode, patient_id, requested_items, tests_requested,
        discount_type, discount_value, discount_amount, payment_method,
        status, cancel_reason, doctor_notes, validated_at, validated_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertRes = db.prepare(`
      INSERT OR REPLACE INTO order_results (order_id, test_id, param_key, value, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    const insertPay = db.prepare(`
      INSERT OR REPLACE INTO payments (id, order_id, type, amount, method, reason, created_by, created_at)
      VALUES (?, ?, 'payment', ?, ?, 'استيراد من النسخة الاحتياطية', ?, ?)
    `);

    for (const o of payload.orders) {
      const reqItems = o.requestedItems || o.requested_items || o.testsRequested || o.tests_requested || [];
      const testsReq = o.testsRequested || o.tests_requested || reqItems;
      const discAmt = Number(o.discountAmount ?? o.discount_amount) || 0;

      insertOrder.run(
        o.id, o.barcode || o.id, o.patientId || o.patient_id,
        JSON.stringify(reqItems), JSON.stringify(testsReq),
        o.discount_type || 'fixed', o.discount_value ?? discAmt, discAmt,
        o.paymentMethod || o.payment_method || 'cash',
        o.status || 'pending', o.cancel_reason || null, o.doctorNotes || o.doctor_notes || '',
        o.validatedAt || o.validated_at || null, o.validatedBy || o.validated_by || null,
        o.createdAt || o.created_at || now
      );

      // Legacy nested results object
      if (o.results && typeof o.results === 'object' && !Array.isArray(o.results)) {
        for (const [tId, paramsObj] of Object.entries(o.results)) {
          if (paramsObj && typeof paramsObj === 'object') {
            for (const [pKey, pVal] of Object.entries(paramsObj)) {
              if (pVal !== undefined && pVal !== null && String(pVal) !== '') {
                insertRes.run(o.id, tId, pKey, String(pVal), o.validatedAt || o.createdAt || now);
              }
            }
          }
        }
      }

      // Legacy paidAmount -> payments table
      const legacyPaid = Number(o.paidAmount) || 0;
      if (legacyPaid > 0 && !Array.isArray(payload.payments)) {
        insertPay.run(`PAY-IMP-${o.id}`, o.id, legacyPaid, o.paymentMethod || 'cash', req.user.name, o.createdAt || now);
      }
    }

    if (Array.isArray(payload.order_results)) {
      const insertFullRes = db.prepare(`
        INSERT OR REPLACE INTO order_results (order_id, test_id, param_key, value, is_not_performed, not_performed_reason, is_manual_override, critical_notified_to, critical_notified_at, entered_by, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const r of payload.order_results) {
        insertFullRes.run(
          r.order_id, r.test_id, r.param_key, r.value || '',
          r.is_not_performed ? 1 : 0, r.not_performed_reason || '', r.is_manual_override ? 1 : 0,
          r.critical_notified_to || null, r.critical_notified_at || null, r.entered_by || null, r.updated_at || now
        );
      }
    }

    if (Array.isArray(payload.payments)) {
      const insertFullPay = db.prepare(`
        INSERT OR REPLACE INTO payments (id, order_id, type, amount, tendered_amount, change_amount, method, reason, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const p of payload.payments) {
        insertFullPay.run(p.id, p.order_id, p.type || 'payment', Number(p.amount) || 0, p.tendered_amount ?? null, Number(p.change_amount) || 0, p.method || 'cash', p.reason || '', p.created_by || null, p.created_at || now);
      }
    }

    // 7. Expenses
    const insertExp = db.prepare('INSERT OR REPLACE INTO expenses (id, title, category, amount, date, notes, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (const e of (payload.expenses || [])) {
      insertExp.run(e.id, e.title || e.category || 'مصروف', e.category || 'عام', Number(e.amount) || 0, e.date || now.slice(0, 10), e.notes || '', e.created_by || null, e.created_at || now);
    }

    // 8. Users (preserve password hashes when missing, hash legacy plain passwords)
    const usersList = Array.isArray(payload.users) ? payload.users : (payload.staff || []);
    const insertUser = db.prepare(`
      INSERT OR REPLACE INTO users (id, name, username, password_hash, role_id, phone, email, status, custom_permissions, joined_date, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const u of usersList) {
      let hash = existingHashes[u.id] || existingHashes[u.username];
      if (!hash) {
        const rawPwd = u.password ? String(u.password) : 'changeme123';
        hash = bcrypt.hashSync(rawPwd, 10);
      }
      insertUser.run(
        u.id, u.name, u.username, hash, u.role_id || u.role || 'receptionist',
        u.phone || '', u.email || '', u.status || 'active',
        u.custom_permissions ? (typeof u.custom_permissions === 'string' ? u.custom_permissions : JSON.stringify(u.custom_permissions)) : null,
        u.joined_date || u.joinedDate || now.slice(0, 10), u.created_at || now
      );
    }

    db.exec('COMMIT');

    logAudit({
      userId: req.user.id,
      userName: req.user.name,
      actionType: 'DATA_IMPORTED',
      entityType: 'backup',
      entityId: check.isLegacyFormat ? 'legacy_json' : 'v2_json',
      newValue: check.counts,
      ip: req.clientIp
    });

    res.json({ success: true, counts: check.counts, message: 'تم استيراد كافة البيانات بنجاح.' });
  } catch (err) {
    db.exec('ROLLBACK');
    console.error('Import error:', err);
    res.status(500).json({ error: 'فشل استيراد البيانات: ' + err.message });
  }
});

// POST /api/backup/reset-clinical - بدء من الصفر (حذف بيانات التجربة: المرضى والطلبات والمصروفات مع إبقاء الدليل والمستخدمين)
router.post('/reset-clinical', authenticateToken, requirePermission('reset_data', 'تصفير بيانات التجربة والبدء من الصفر'), (req, res) => {
  const { confirmText } = req.body || {};
  if (String(confirmText || '').trim() !== 'ابدأ من الصفر') {
    return res.status(400).json({ error: 'يرجى كتابة عبارة "ابدأ من الصفر" للتأكيد.' });
  }

  try { createDatabaseBackup('pre-reset'); } catch {}

  db.exec('BEGIN');
  try {
    db.exec(`
      DELETE FROM order_results;
      DELETE FROM samples;
      DELETE FROM payments;
      DELETE FROM orders;
      DELETE FROM patients;
      DELETE FROM expenses;
      DELETE FROM day_closes;
      DELETE FROM qc_logs;
    `);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: 'تعذر مسح البيانات: ' + err.message });
  }

  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'DATA_RESET_CLINICAL',
    entityType: 'system',
    entityId: 'reset-clinical',
    reason: 'ابدأ من الصفر - تصفير بيانات التجربة',
    ip: req.clientIp
  });

  res.json({ success: true, message: 'تم مسح كافة بيانات التجربة بنجاح والبدء بسجل نظيف.' });
});

module.exports = router;
