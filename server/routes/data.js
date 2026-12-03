const express = require('express');
const { db, getSetting, setSetting, logAudit } = require('../db');
const { authenticateToken, requirePermission } = require('../middleware/auth');
const LabTotals = require('../../shared/totals');

const router = express.Router();

// إخفاء اسم المريض في صفحة التحقق العامة: الأحرف الأولى فقط (مثال: محمد أحمد علي -> م. أ. ع.)
function maskPatientName(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'غير محدد';
  return parts.map(p => p[0] + '.').join(' ');
}

async function loadFullCatalog() {
  const [testRows, paramRows, rangeRows, pkgRows] = await Promise.all([
    db.all('SELECT * FROM test_catalog ORDER BY category, name_ar'),
    db.all('SELECT * FROM test_parameters ORDER BY sort_order'),
    db.all('SELECT * FROM reference_ranges'),
    db.all('SELECT * FROM packages ORDER BY name_ar')
  ]);

  const tests = testRows.map(t => ({
    ...t,
    nameAr: t.name_ar,
    nameEn: t.name_en,
    resultType: t.result_type,
    choiceOptions: t.choice_options ? JSON.parse(t.choice_options) : ['سلبي', 'إيجابي', 'أثر', '+1', '+2', '+3'],
    normalChoice: t.normal_choice || 'سلبي',
    isActive: t.is_active === 1,
    isCalculated: t.is_calculated === 1,
    formulaKey: t.formula_key,
    parameters: paramRows.filter(p => p.test_id === t.id).map(p => ({
      ...p,
      key: p.param_key,
      min: p.min_val,
      max: p.max_val,
      femaleMin: p.female_min,
      femaleMax: p.female_max,
      plausibleMin: p.plausible_min,
      plausibleMax: p.plausible_max,
      criticalLow: p.critical_low,
      criticalHigh: p.critical_high,
      precision: p.precision_digits
    })),
    referenceRanges: rangeRows.filter(r => r.test_id === t.id)
  }));

  const packages = pkgRows.map(p => ({
    ...p,
    nameAr: p.name_ar,
    nameEn: p.name_en,
    active: p.active === 1,
    testIds: JSON.parse(p.test_ids || '[]')
  }));

  return { tests, packages };
}

async function hydrateOrder(o, tests, packages, preloaded = null) {
  const reqItems = JSON.parse(o.requested_items || '[]');

  // لقطة الأسعار وقت الحجز: الزيارات القديمة لا تتغير حساباتها عند تعديل سعر تحليل في الدليل
  let priceOverrides = null;
  if (o.price_snapshot) {
    try {
      const snap = JSON.parse(o.price_snapshot);
      if (Array.isArray(snap)) {
        priceOverrides = new Map(snap.map(s => [s.id, Number(s.price)]));
      }
    } catch (_) { priceOverrides = null; }
  }
  let effTests = tests;
  let effPackages = packages;
  if (priceOverrides && priceOverrides.size > 0) {
    effTests = tests.map(t => priceOverrides.has(t.id) ? { ...t, price: priceOverrides.get(t.id) } : t);
    effPackages = packages.map(p => priceOverrides.has(p.id) ? { ...p, price: priceOverrides.get(p.id) } : p);
  }

  const payments = preloaded
    ? (preloaded.paymentsByOrder.get(o.id) || [])
    : await db.all('SELECT * FROM payments WHERE order_id = ? ORDER BY created_at ASC', o.id);
  const totals = LabTotals.computeOrderTotals({
    requestedItems: reqItems,
    testsCatalog: effTests,
    packagesCatalog: effPackages,
    discountType: o.discount_type || 'fixed',
    discountValue: o.discount_value ?? o.discount_amount ?? 0,
    homeFee: o.home_fee || 0,
    payments
  });

  const resultRows = preloaded
    ? (preloaded.resultsByOrder.get(o.id) || [])
    : await db.all('SELECT * FROM order_results WHERE order_id = ?', o.id);
  const results = {};
  const resultMeta = {};
  for (const r of resultRows) {
    if (!results[r.test_id]) results[r.test_id] = {};
    if (!resultMeta[r.test_id]) resultMeta[r.test_id] = {};
    results[r.test_id][r.param_key] = r.value;
    resultMeta[r.test_id][r.param_key] = {
      isNotPerformed: r.is_not_performed === 1,
      notPerformedReason: r.not_performed_reason || '',
      isManualOverride: r.is_manual_override === 1,
      criticalNotifiedTo: r.critical_notified_to || null,
      criticalNotifiedAt: r.critical_notified_at || null
    };
  }

  const samples = preloaded
    ? (preloaded.samplesByOrder.get(o.id) || [])
    : await db.all('SELECT * FROM samples WHERE order_id = ?', o.id);

  return {
    id: o.id,
    barcode: o.barcode,
    patientId: o.patient_id,
    requestedItems: reqItems,
    testsRequested: totals.expandedTestIds,
    lineItems: totals.lineItems,
    testsSubtotal: totals.testsSubtotal,
    homeFee: totals.homeFee,
    totalAmount: totals.subtotal,
    discountType: o.discount_type,
    discountValue: o.discount_value,
    discountAmount: totals.discountAmount,
    netAmount: totals.netAmount,
    paidAmount: totals.paidAmount,
    refundedAmount: totals.refundedAmount,
    netPaid: totals.netPaid,
    remainingAmount: totals.remainingAmount,
    lastTendered: totals.lastTendered,
    lastChange: totals.lastChange,
    paymentMethod: o.payment_method,
    payments,
    status: o.status,
    cancelReason: o.cancel_reason,
    doctorNotes: o.doctor_notes || '',
    validatedAt: o.validated_at,
    validatedBy: o.validated_by,
    verificationHash: o.verification_hash,
    homeCollection: o.home_collection === 1,
    homeAddress: o.home_address,
    homeArea: o.home_area,
    homeTime: o.home_time,
    collectorId: o.collector_id,
    homeStatus: o.home_status,
    referredByDoctorId: o.referred_by_doctor_id,
    results,
    resultMeta,
    samples,
    createdAt: o.created_at
  };
}

// GET /api/bootstrap - تحميل بيانات النظام كاملة من السيرفر حسب صلاحية المستخدم
router.get('/bootstrap', authenticateToken, async (req, res) => {
  const { tests, packages } = await loadFullCatalog();
  const canSeeFinances = req.permissions.includes('view_finance') || req.permissions.includes('view_dashboard_finances');
  const canSeeStaff = req.permissions.includes('view_staff');

  const [
    patientRows, rawOrders, allPayments, allResults, allSamples,
    contractRows, doctors, expenses, roleRows, staffRows,
    reagents, dayCloses,
    labProfile, inactivityTimeoutMinutes, maxDiscountPercent, ptNormalMean, ptIsi
  ] = await Promise.all([
    db.all('SELECT * FROM patients ORDER BY created_at DESC'),
    db.all('SELECT * FROM orders ORDER BY created_at DESC'),
    db.all('SELECT * FROM payments ORDER BY created_at ASC'),
    db.all('SELECT * FROM order_results'),
    db.all('SELECT * FROM samples'),
    db.all('SELECT * FROM contracts'),
    db.all('SELECT * FROM doctors'),
    canSeeFinances ? db.all('SELECT * FROM expenses ORDER BY date DESC, created_at DESC') : Promise.resolve([]),
    db.all('SELECT * FROM roles'),
    canSeeStaff ? db.all('SELECT id, name, username, role_id AS role, phone, email, status, custom_permissions, joined_date AS joinedDate FROM users') : Promise.resolve([]),
    req.permissions.includes('view_reagents') ? db.all('SELECT * FROM reagents') : Promise.resolve([]),
    canSeeFinances ? db.all('SELECT * FROM day_closes ORDER BY close_date DESC') : Promise.resolve([]),
    getSetting('labProfile', {}),
    getSetting('inactivityTimeoutMinutes', 30),
    getSetting('maxDiscountPercent', 25),
    getSetting('ptNormalMean', 12.0),
    getSetting('ptIsi', 1.1)
  ]);

  const groupByOrder = (rows) => {
    const map = new Map();
    for (const r of rows) {
      if (!map.has(r.order_id)) map.set(r.order_id, []);
      map.get(r.order_id).push(r);
    }
    return map;
  };
  const preloaded = {
    paymentsByOrder: groupByOrder(allPayments),
    resultsByOrder: groupByOrder(allResults),
    samplesByOrder: groupByOrder(allSamples)
  };

  const patients = patientRows.map(p => ({
    id: p.id,
    name: p.name,
    age: p.age,
    ageUnit: p.age_unit || 'years',
    birthDate: p.birth_date,
    gender: p.gender,
    phone: p.phone,
    isPregnant: p.is_pregnant === 1,
    doctorId: p.doctor_id,
    doctor: p.doctor_name,
    contractId: p.contract_id,
    createdAt: p.created_at
  }));

  const orders = await Promise.all(rawOrders.map(o => hydrateOrder(o, tests, packages, preloaded)));
  const contracts = contractRows.map(c => ({
    id: c.id,
    name: c.name,
    discountPercent: c.discount_percent,
    patientSharePercent: c.patient_share_percent,
    active: c.active === 1
  }));
  const roles = roleRows.map(r => ({
    ...r,
    permissions: JSON.parse(r.permissions || '[]')
  }));
  const staff = staffRows.map(u => ({
    ...u,
    customPermissions: u.custom_permissions ? JSON.parse(u.custom_permissions) : null
  }));

  res.json({
    labProfile,
    settings: {
      inactivityTimeoutMinutes: Number(inactivityTimeoutMinutes) || 30,
      maxDiscountPercent: Number(maxDiscountPercent) || 25,
      ptNormalMean: Number(ptNormalMean) || 12.0,
      ptIsi: Number(ptIsi) || 1.1
    },
    tests,
    packages,
    contracts,
    doctors,
    patients,
    orders,
    expenses,
    roles,
    staff,
    reagents,
    dayCloses
  });
});

// PUT /api/settings
router.put('/settings', authenticateToken, requirePermission('manage_settings', 'تعديل إعدادات المعمل'), async (req, res) => {
  const { labProfile, inactivityTimeoutMinutes, maxDiscountPercent, ptNormalMean, ptIsi } = req.body || {};
  const oldProfile = await getSetting('labProfile', {});

  if (labProfile && typeof labProfile === 'object') {
    await setSetting('labProfile', { ...oldProfile, ...labProfile });
  }
  if (inactivityTimeoutMinutes !== undefined) {
    const mins = Math.max(1, Math.min(480, Number(inactivityTimeoutMinutes) || 30));
    await setSetting('inactivityTimeoutMinutes', mins);
  }
  if (maxDiscountPercent !== undefined) {
    const disc = Math.max(0, Math.min(100, Number(maxDiscountPercent) || 0));
    await setSetting('maxDiscountPercent', disc);
  }
  if (ptNormalMean !== undefined) await setSetting('ptNormalMean', Number(ptNormalMean) || 12.0);
  if (ptIsi !== undefined) await setSetting('ptIsi', Number(ptIsi) || 1.1);

  const newProfile = await getSetting('labProfile', {});
  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'SETTINGS_UPDATED',
    entityType: 'settings',
    entityId: 'labProfile',
    oldValue: oldProfile,
    newValue: newProfile,
    ip: req.clientIp
  });

  res.json({ success: true, labProfile: newProfile });
});

// GET /api/verify/:code - التحقق من صحة تقرير برقم التحقق أو الباركود أو رقم الطلب
router.get('/verify/:code', async (req, res) => {
  const code = String(req.params.code || '').trim();
  if (!code) return res.status(400).json({ valid: false, error: 'يرجى إدخال رمز التحقق أو الباركود.' });

  const row = await db.get(`
    SELECT o.id, o.barcode, o.status, o.validated_at, o.validated_by, o.verification_hash, o.tests_requested,
           p.name AS patient_name
    FROM orders o
    LEFT JOIN patients p ON p.id = o.patient_id
    WHERE o.verification_hash = ? OR o.id = ? OR o.barcode = ?
    LIMIT 1
  `, code, code, code);

  if (!row) {
    return res.status(404).json({ valid: false, error: 'لم يتم العثور على أي تقرير مطابق لهذا الرمز.' });
  }

  const lab = await getSetting('labProfile', {});
  const testsArr = JSON.parse(row.tests_requested || '[]');
  res.json({
    valid: row.status === 'validated',
    orderId: row.id,
    barcode: row.barcode,
    patientName: maskPatientName(row.patient_name),
    status: row.status,
    validatedAt: row.validated_at,
    validatedBy: row.validated_by,
    verificationHash: row.verification_hash || row.id,
    testsCount: testsArr.length,
    labNameAr: lab.nameAr || 'معمل التحاليل الطبية'
  });
});

module.exports = {
  router,
  loadFullCatalog,
  hydrateOrder
};
