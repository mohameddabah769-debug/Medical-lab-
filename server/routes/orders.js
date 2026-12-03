const crypto = require('crypto');
const express = require('express');
const QRCode = require('qrcode');
const { db, getSetting, logAudit } = require('../db');
const { authenticateToken, requirePermission } = require('../middleware/auth');
const LabTotals = require('../../shared/totals');
const { loadFullCatalog, hydrateOrder } = require('./data');
const { generateReportPdf } = require('../pdf');

const router = express.Router();

async function generateOrderIds() {
  const today = new Date();
  const yy = String(today.getFullYear()).slice(-2);
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  let num = ((await db.get('SELECT COUNT(*) AS c FROM orders'))?.c || 0) + 1;
  let orderId = `ORD-${today.getFullYear()}-${String(num).padStart(4, '0')}`;
  let barcode = `${yy}${mm}${dd}-${String(num).padStart(4, '0')}`;
  while (await db.get('SELECT 1 FROM orders WHERE id = ? OR barcode = ?', orderId, barcode)) {
    num++;
    orderId = `ORD-${today.getFullYear()}-${String(num).padStart(4, '0')}`;
    barcode = `${yy}${mm}${dd}-${String(num).padStart(4, '0')}`;
  }
  return { orderId, barcode };
}

// POST /api/orders - إنشاء زيارة وحجز جديد
router.post('/', authenticateToken, requirePermission('create_order', 'حجز زيارة جديدة'), async (req, res) => {
  const {
    patientId, testIds, discountType = 'fixed', discountValue = 0,
    paidAmount = 0, paymentMethod = 'cash',
    homeCollection = false, homeAddress = '', homeArea = '', homeTime = '', homeFee = 0,
    referredByDoctorId = null
  } = req.body || {};

  if (!patientId) return res.status(400).json({ error: 'يرجى تحديد المريض.' });
  const patient = await db.get('SELECT * FROM patients WHERE id = ?', patientId);
  if (!patient) return res.status(404).json({ error: 'المريض غير موجود.' });

  if (!Array.isArray(testIds) || testIds.filter(Boolean).length === 0) {
    return res.status(400).json({ error: 'يرجى اختيار تحليل أو باقة واحدة على الأقل.' });
  }

  const cleanItems = [...new Set(testIds.filter(Boolean))];
  const { tests, packages } = await loadFullCatalog();

  // رفض التحاليل المؤرشفة أو الباقات المعطلة من الحجوزات الجديدة
  for (const itemId of cleanItems) {
    const pkg = packages.find(p => p.id === itemId);
    if (pkg && pkg.active === false) {
      return res.status(400).json({ error: `الباقة "${pkg.nameAr}" معطلة ولا يمكن حجزها.` });
    }
    if (!pkg) {
      const t = tests.find(x => x.id === itemId);
      if (t && t.isActive === false) {
        return res.status(400).json({ error: `التحليل "${t.nameAr}" مؤرشف ولا يمكن حجزه. يمكن استرجاعه من شاشة إدارة التحاليل.` });
      }
    }
  }

  const checked = [];
  for (const itemId of cleanItems) {
    const overlap = LabTotals.findSelectionOverlap(itemId, checked, packages, tests);
    if (overlap.hasOverlap) {
      return res.status(400).json({ error: overlap.message });
    }
    checked.push(itemId);
  }

  const totals = LabTotals.computeOrderTotals({
    requestedItems: cleanItems,
    testsCatalog: tests,
    packagesCatalog: packages,
    discountType,
    discountValue,
    homeFee: homeCollection ? (Number(homeFee) || 0) : 0,
    payments: []
  });

  if (totals.expandedTestIds.length === 0) {
    return res.status(400).json({ error: 'لم يتم العثور على تحاليل صالحة في الدليل.' });
  }

  const maxDiscPct = Number(await getSetting('maxDiscountPercent', 25)) || 25;
  const effectivePct = totals.subtotal > 0 ? (totals.discountAmount / totals.subtotal) * 100 : 0;
  if (effectivePct > maxDiscPct + 0.01) {
    return res.status(403).json({
      error: `نسبة الخصم (${effectivePct.toFixed(1)}%) تتجاوز الحد الأقصى المسموح (${maxDiscPct}%).`
    });
  }

  const { orderId, barcode } = await generateOrderIds();
  const now = new Date().toISOString();
  const tendered = Math.max(0, Number(paidAmount) || 0);
  if (tendered > totals.netAmount + 0.01) {
    return res.status(400).json({
      error: `المبلغ المدفوع (${LabTotals.round2(tendered)} ج.م) أكبر من صافي المطلوب (${totals.netAmount} ج.م). يرجى إدخال مبلغ لا يتجاوز المطلوب.`
    });
  }
  const actualPaid = LabTotals.round2(Math.min(tendered, totals.netAmount));
  const changeAmount = LabTotals.round2(Math.max(0, tendered - actualPaid));
  const priceSnapshot = JSON.stringify(totals.lineItems.map(li => ({ id: li.id, type: li.type, price: li.price })));

  try {
    await db.transaction(async (tx) => {
      await tx.run(`
        INSERT INTO orders (
          id, barcode, patient_id, requested_items, tests_requested,
          discount_type, discount_value, discount_amount,
          home_collection, home_address, home_area, home_time, home_fee, home_status,
          referred_by_doctor_id, payment_method, status, price_snapshot, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
      `,
        orderId, barcode, patient.id,
        JSON.stringify(cleanItems), JSON.stringify(totals.expandedTestIds),
        discountType, Number(discountValue) || 0, totals.discountAmount,
        homeCollection ? 1 : 0, homeAddress, homeArea, homeTime, totals.homeFee, homeCollection ? 'assigned' : null,
        referredByDoctorId || null, paymentMethod, priceSnapshot, req.user.name, now
      );

      if (actualPaid > 0 || tendered > 0) {
        await tx.run(`
          INSERT INTO payments (id, order_id, type, amount, tendered_amount, change_amount, method, reason, created_by, created_at)
          VALUES (?, ?, 'payment', ?, ?, ?, ?, 'دفعة عند الحجز', ?, ?)
        `, `PAY-${Date.now()}-${Math.floor(Math.random() * 100)}`, orderId, actualPaid, tendered, changeAmount, paymentMethod, req.user.name, now);
      }

      const tubeMap = new Map();
      for (const tId of totals.expandedTestIds) {
        const t = tests.find(x => x.id === tId);
        const tube = t ? (t.tube || 'Serum') : 'Serum';
        if (!tubeMap.has(tube)) tubeMap.set(tube, []);
        tubeMap.get(tube).push(tId);
      }
      let tubeIdx = 1;
      for (const tubeType of tubeMap.keys()) {
        const sBarcode = `${barcode}-T${tubeIdx++}`;
        await tx.run(`
          INSERT INTO samples (id, order_id, tube_type, barcode, status, updated_at)
          VALUES (?, ?, ?, ?, 'awaiting_collection', ?)
        `, `SMP-${orderId}-${tubeIdx - 1}`, orderId, tubeType, sBarcode, now);
      }
    });
  } catch (err) {
    return res.status(500).json({ error: 'تعذر إنشاء الحجز: ' + err.message });
  }

  const createdRow = await db.get('SELECT * FROM orders WHERE id = ?', orderId);
  const hydrated = await hydrateOrder(createdRow, tests, packages);

  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'ORDER_CREATED',
    entityType: 'order',
    entityId: orderId,
    newValue: { patientId: patient.id, netAmount: hydrated.netAmount, paidAmount: hydrated.paidAmount, testsCount: totals.expandedTestIds.length },
    ip: req.clientIp
  });

  res.status(201).json({ order: hydrated });
});

// POST /api/orders/:id/pay - تحصيل دفعة مالية على طلب قائم
router.post('/:id/pay', authenticateToken, requirePermission('collect_payment', 'تحصيل متبقي مالي'), async (req, res) => {
  const orderRow = await db.get('SELECT * FROM orders WHERE id = ?', req.params.id);
  if (!orderRow) return res.status(404).json({ error: 'الطلب غير موجود.' });
  if (orderRow.status === 'cancelled') return res.status(400).json({ error: 'لا يمكن التحصيل على طلب ملغي.' });

  const todayStr = new Date().toISOString().slice(0, 10);
  const closedDay = await db.get("SELECT id FROM day_closes WHERE close_date = ? AND status = 'closed'", todayStr);
  if (closedDay) {
    return res.status(400).json({ error: `اليوم (${todayStr}) مقفول محاسبياً ولا يمكن تحصيل دفعات جديدة قبل إعادة فتحه من المدير.` });
  }

  const { amount, method = 'cash' } = req.body || {};
  const payAmt = LabTotals.round2(amount);
  if (isNaN(payAmt) || payAmt <= 0) {
    return res.status(400).json({ error: 'يرجى إدخال مبلغ تحصيل أكبر من صفر.' });
  }

  const { tests, packages } = await loadFullCatalog();
  const hydrated = await hydrateOrder(orderRow, tests, packages);
  if (payAmt > hydrated.remainingAmount + 0.01) {
    return res.status(400).json({
      error: `المبلغ المدخل (${payAmt} ج.م) يتجاوز المتبقي المستحق (${hydrated.remainingAmount} ج.م).`
    });
  }

  const now = new Date().toISOString();
  await db.run(`
    INSERT INTO payments (id, order_id, type, amount, tendered_amount, change_amount, method, reason, created_by, created_at)
    VALUES (?, ?, 'payment', ?, ?, 0, ?, 'تحصيل متبقي فاتورة', ?, ?)
  `, `PAY-${Date.now()}`, orderRow.id, payAmt, payAmt, method, req.user.name, now);

  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'PAYMENT_COLLECTED',
    entityType: 'order',
    entityId: orderRow.id,
    oldValue: { paidAmount: hydrated.paidAmount, remainingAmount: hydrated.remainingAmount },
    newValue: { collectedNow: payAmt, method },
    ip: req.clientIp
  });

  const updated = await hydrateOrder(await db.get('SELECT * FROM orders WHERE id = ?', orderRow.id), tests, packages);
  res.json({ success: true, collectedAmount: payAmt, order: updated, message: `تم تحصيل مبلغ ${payAmt} ج.م بنجاح.` });
});

// POST /api/orders/:id/results - حفظ مسودة النتائج أو تحديثها
router.post('/:id/results', authenticateToken, requirePermission('enter_results', 'إدخال النتائج المخبرية'), async (req, res) => {
  const orderRow = await db.get('SELECT * FROM orders WHERE id = ?', req.params.id);
  if (!orderRow) return res.status(404).json({ error: 'الطلب غير موجود.' });
  if (orderRow.status === 'cancelled') return res.status(400).json({ error: 'لا يمكن إدخال نتائج لطلب ملغي.' });

  const { results = {}, resultMeta = {}, doctorNotes = '', reason = '' } = req.body || {};
  const isPostApprovalEdit = orderRow.status === 'validated';
  const now = new Date().toISOString();

  const orderSamples = await db.all('SELECT * FROM samples WHERE order_id = ?', orderRow.id);
  const { tests, packages } = await loadFullCatalog();
  for (const tId of Object.keys(results || {})) {
    const hasVal = results[tId] && Object.values(results[tId]).some(v => v !== undefined && v !== null && String(v).trim() !== '');
    if (!hasVal) continue;
    const tObj = tests.find(x => x.id === tId);
    if (tObj) {
      const smp = orderSamples.find(s => s.tube_type === tObj.tube);
      if (smp && (smp.status === 'rejected' || smp.status === 'redraw')) {
        return res.status(400).json({ error: `لا يمكن إدخال نتيجة "${tObj.nameAr}" لأن عينته (${smp.barcode}) مرفوضة أو تحتاج إعادة سحب.` });
      }
    }
  }

  const oldResults = await db.all('SELECT test_id, param_key, value FROM order_results WHERE order_id = ?', orderRow.id);

  try {
    await db.transaction(async (tx) => {
      const allTestIds = new Set([...Object.keys(results || {}), ...Object.keys(resultMeta || {})]);
      for (const testId of allTestIds) {
        const paramsObj = (results && results[testId]) || {};
        const metaObj = (resultMeta && resultMeta[testId]) || {};
        const allParamKeys = new Set([...Object.keys(paramsObj), ...Object.keys(metaObj)]);
        for (const paramKey of allParamKeys) {
          const val = paramsObj[paramKey];
          const meta = metaObj[paramKey] || {};
          await tx.run(`
            INSERT INTO order_results (order_id, test_id, param_key, value, is_not_performed, not_performed_reason, is_manual_override, critical_notified_to, critical_notified_at, entered_by, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(order_id, test_id, param_key) DO UPDATE SET
              value = excluded.value,
              is_not_performed = excluded.is_not_performed,
              not_performed_reason = excluded.not_performed_reason,
              is_manual_override = excluded.is_manual_override,
              critical_notified_to = COALESCE(excluded.critical_notified_to, order_results.critical_notified_to),
              critical_notified_at = COALESCE(excluded.critical_notified_at, order_results.critical_notified_at),
              entered_by = excluded.entered_by,
              updated_at = excluded.updated_at
          `,
            orderRow.id, testId, paramKey, val !== undefined && val !== null ? String(val) : '',
            meta.isNotPerformed ? 1 : 0, meta.notPerformedReason || '',
            meta.isManualOverride ? 1 : 0,
            meta.criticalNotifiedTo || null, meta.criticalNotifiedAt || null,
            req.user.name, now
          );
        }
      }

      const nextStatus = orderRow.status === 'validated' ? 'validated' : 'completed';
      await tx.run('UPDATE orders SET doctor_notes = ?, status = ?, updated_at = ? WHERE id = ?',
        String(doctorNotes || ''), nextStatus, now, orderRow.id);

      for (const testId of allTestIds) {
        const paramsObj = (results && results[testId]) || {};
        const metaObj = (resultMeta && resultMeta[testId]) || {};
        const hasEnteredVal = Object.values(paramsObj).some(v => v !== undefined && v !== null && String(v).trim() !== '');
        const allSkipped = Object.values(metaObj).some(m => m && m.isNotPerformed);
        if (!hasEnteredVal || allSkipped) continue;

        const linkedReagents = await tx.all('SELECT * FROM reagents WHERE linked_test_id = ?', testId);
        for (const reg of linkedReagents) {
          const alreadyDeducted = await tx.get('SELECT 1 FROM reagent_deductions WHERE order_id = ? AND test_id = ? AND reagent_id = ?', orderRow.id, testId, reg.id);
          if (alreadyDeducted) continue;
          const consumeQty = Number(reg.consume_per_test) || 1;
          const newQty = Math.max(0, Number(reg.quantity) - consumeQty);
          await tx.run('UPDATE reagents SET quantity = ?, updated_at = ? WHERE id = ?', newQty, now, reg.id);
          await tx.run('INSERT INTO reagent_deductions (order_id, test_id, reagent_id, qty, deducted_at) VALUES (?, ?, ?, ?, ?)', orderRow.id, testId, reg.id, consumeQty, now);
        }
      }
    });
  } catch (err) {
    return res.status(500).json({ error: 'تعذر حفظ النتائج: ' + err.message });
  }

  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: isPostApprovalEdit ? 'RESULT_EDITED_AFTER_APPROVAL' : 'RESULTS_SAVED',
    entityType: 'order',
    entityId: orderRow.id,
    oldValue: oldResults,
    newValue: results,
    reason: reason || null,
    ip: req.clientIp
  });

  for (const [tId, metaObj] of Object.entries(resultMeta || {})) {
    for (const [pKey, meta] of Object.entries(metaObj || {})) {
      if (meta && meta.criticalNotifiedTo) {
        await logAudit({
          userId: req.user.id,
          userName: req.user.name,
          actionType: 'CRITICAL_VALUE_NOTIFIED',
          entityType: 'order_result',
          entityId: `${orderRow.id}:${tId}:${pKey}`,
          newValue: { notifiedTo: meta.criticalNotifiedTo, notifiedAt: meta.criticalNotifiedAt, value: results?.[tId]?.[pKey] },
          reason: `تم إبلاغ ${meta.criticalNotifiedTo}`,
          ip: req.clientIp
        });
      }
    }
  }

  res.json({ success: true, order: await hydrateOrder(await db.get('SELECT * FROM orders WHERE id = ?', orderRow.id), tests, packages) });
});

// POST /api/orders/:id/approve - اعتماد التقرير الطبي (يمنع اعتماد أي تقرير ناقص)
router.post('/:id/approve', authenticateToken, requirePermission('approve_results', 'اعتماد النتائج الطبية'), async (req, res) => {
  const orderRow = await db.get('SELECT * FROM orders WHERE id = ?', req.params.id);
  if (!orderRow) return res.status(404).json({ error: 'الطلب غير موجود.' });
  if (orderRow.status === 'cancelled') return res.status(400).json({ error: 'لا يمكن اعتماد طلب ملغي.' });

  const { tests, packages } = await loadFullCatalog();
  const hydrated = await hydrateOrder(orderRow, tests, packages);
  const missingTests = [];

  for (const tId of hydrated.testsRequested) {
    const test = tests.find(t => t.id === tId);
    if (!test) continue;
    const params = test.parameters || [];
    const testRes = hydrated.results[tId] || {};
    const testMeta = hydrated.resultMeta[tId] || {};

    let hasMissing = false;
    for (const p of params) {
      const meta = testMeta[p.key] || {};
      const val = testRes[p.key];
      if (!meta.isNotPerformed && (val === undefined || val === null || String(val).trim() === '')) {
        hasMissing = true;
        break;
      }
    }
    if (params.length === 0) {
      const meta = testMeta['result'] || {};
      const val = testRes['result'];
      if (!meta.isNotPerformed && (val === undefined || val === null || String(val).trim() === '')) {
        hasMissing = true;
      }
    }
    if (hasMissing) missingTests.push(test.nameAr);
  }

  if (missingTests.length > 0) {
    return res.status(400).json({
      error: `لا يمكن اعتماد التقرير لوجود تحاليل بدون نتائج: ${missingTests.join('، ')}. يرجى إكمال النتائج أو تحديد (لم يُجرَ) مع السبب.`
    });
  }

  const now = new Date().toISOString();
  const hashPayload = JSON.stringify({ id: orderRow.id, results: hydrated.results, validatedAt: now });
  const verificationHash = crypto.createHash('sha256').update(hashPayload).digest('hex').slice(0, 16).toUpperCase();

  await db.run("UPDATE orders SET status = 'validated', validated_at = ?, validated_by = ?, verification_hash = ?, updated_at = ? WHERE id = ?",
    now, req.user.name, verificationHash, now, orderRow.id);

  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'ORDER_APPROVED',
    entityType: 'order',
    entityId: orderRow.id,
    oldValue: { status: orderRow.status },
    newValue: { status: 'validated', validatedBy: req.user.name },
    ip: req.clientIp
  });

  res.json({ success: true, order: await hydrateOrder(await db.get('SELECT * FROM orders WHERE id = ?', orderRow.id), tests, packages) });
});

// POST /api/orders/:id/unapprove - إلغاء اعتماد التقرير (يتطلب سبب مكتوب)
router.post('/:id/unapprove', authenticateToken, requirePermission('unapprove_results', 'إلغاء اعتماد تقرير'), async (req, res) => {
  const orderRow = await db.get('SELECT * FROM orders WHERE id = ?', req.params.id);
  if (!orderRow) return res.status(404).json({ error: 'الطلب غير موجود.' });
  const { reason } = req.body || {};
  if (!reason || String(reason).trim().length < 3) {
    return res.status(400).json({ error: 'يجب كتابة سبب واضح لإلغاء اعتماد التقرير الطبي.' });
  }

  const now = new Date().toISOString();
  await db.run("UPDATE orders SET status = 'completed', validated_at = NULL, validated_by = NULL, updated_at = ? WHERE id = ?", now, orderRow.id);

  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'ORDER_UNAPPROVED',
    entityType: 'order',
    entityId: orderRow.id,
    oldValue: { status: 'validated', validatedBy: orderRow.validated_by },
    newValue: { status: 'completed' },
    reason: String(reason).trim(),
    ip: req.clientIp
  });

  const { tests, packages } = await loadFullCatalog();
  res.json({ success: true, order: await hydrateOrder(await db.get('SELECT * FROM orders WHERE id = ?', orderRow.id), tests, packages) });
});

// PUT /api/orders/:id - تعديل الحجز (إضافة/حذف تحاليل أو خصم) قبل اعتماد أي نتيجة
router.put('/:id', authenticateToken, requirePermission('edit_order', 'تعديل الحجز'), async (req, res) => {
  const orderRow = await db.get('SELECT * FROM orders WHERE id = ?', req.params.id);
  if (!orderRow) return res.status(404).json({ error: 'الطلب غير موجود.' });
  if (orderRow.status === 'validated') {
    return res.status(400).json({ error: 'لا يمكن تعديل حجز تم اعتماد نتائجه رسمياً. يجب فك الاعتماد أولاً.' });
  }
  if (orderRow.status === 'cancelled') {
    return res.status(400).json({ error: 'لا يمكن تعديل حجز ملغي.' });
  }

  const { testIds, discountType = 'fixed', discountValue = 0 } = req.body || {};
  if (!Array.isArray(testIds) || testIds.filter(Boolean).length === 0) {
    return res.status(400).json({ error: 'يجب اختيار تحليل أو باقة واحدة على الأقل.' });
  }

  const cleanItems = [...new Set(testIds.filter(Boolean))];
  const { tests, packages } = await loadFullCatalog();

  // رفض التحاليل المؤرشفة أو الباقات المعطلة عند تعديل الحجز أيضاً
  // (يُسمح بالعناصر الموجودة أصلاً في الحجز حتى لو أُرشفت لاحقاً، ويُرفض الجديد منها فقط)
  const existingItems = new Set(JSON.parse(orderRow.requested_items || '[]'));
  for (const itemId of cleanItems) {
    if (existingItems.has(itemId)) continue;
    const pkg = packages.find(p => p.id === itemId);
    if (pkg && pkg.active === false) {
      return res.status(400).json({ error: `الباقة "${pkg.nameAr}" معطلة ولا يمكن حجزها.` });
    }
    if (!pkg) {
      const t = tests.find(x => x.id === itemId);
      if (t && t.isActive === false) {
        return res.status(400).json({ error: `التحليل "${t.nameAr}" مؤرشف ولا يمكن إضافته للحجز.` });
      }
    }
  }

  const checked = [];
  for (const itemId of cleanItems) {
    const overlap = LabTotals.findSelectionOverlap(itemId, checked, packages, tests);
    if (overlap.hasOverlap) return res.status(400).json({ error: overlap.message });
    checked.push(itemId);
  }

  const oldHydrated = await hydrateOrder(orderRow, tests, packages);
  const totals = LabTotals.computeOrderTotals({
    requestedItems: cleanItems,
    testsCatalog: tests,
    packagesCatalog: packages,
    discountType,
    discountValue,
    homeFee: orderRow.home_fee || 0,
    payments: []
  });

  const maxDiscPct = Number(await getSetting('maxDiscountPercent', 25)) || 25;
  const effectivePct = totals.subtotal > 0 ? (totals.discountAmount / totals.subtotal) * 100 : 0;
  if (effectivePct > maxDiscPct + 0.01) {
    return res.status(403).json({ error: `نسبة الخصم تتجاوز الحد المسموح (${maxDiscPct}%).` });
  }

  const now = new Date().toISOString();
  const priceSnapshot = JSON.stringify(totals.lineItems.map(li => ({ id: li.id, type: li.type, price: li.price })));
  await db.run(`
    UPDATE orders SET requested_items = ?, tests_requested = ?, discount_type = ?, discount_value = ?, discount_amount = ?, price_snapshot = ?, updated_at = ?
    WHERE id = ?
  `, JSON.stringify(cleanItems), JSON.stringify(totals.expandedTestIds), discountType, Number(discountValue) || 0, totals.discountAmount, priceSnapshot, now, orderRow.id);

  const updated = await hydrateOrder(await db.get('SELECT * FROM orders WHERE id = ?', orderRow.id), tests, packages);
  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'ORDER_EDITED',
    entityType: 'order',
    entityId: orderRow.id,
    oldValue: { requestedItems: oldHydrated.requestedItems, netAmount: oldHydrated.netAmount },
    newValue: { requestedItems: updated.requestedItems, netAmount: updated.netAmount },
    ip: req.clientIp
  });

  res.json({ success: true, order: updated });
});

// POST /api/orders/:id/cancel - إلغاء الحجز مع سبب إلزامي (يبقى في السجلات كملغي)
router.post('/:id/cancel', authenticateToken, requirePermission('cancel_order', 'إلغاء حجز'), async (req, res) => {
  const orderRow = await db.get('SELECT * FROM orders WHERE id = ?', req.params.id);
  if (!orderRow) return res.status(404).json({ error: 'الطلب غير موجود.' });
  if (orderRow.status === 'cancelled') return res.status(400).json({ error: 'الطلب ملغي بالفعل.' });

  const { reason } = req.body || {};
  if (!reason || String(reason).trim().length < 3) {
    return res.status(400).json({ error: 'يرجى كتابة سبب إلغاء الحجز (3 أحرف على الأقل).' });
  }

  const now = new Date().toISOString();
  await db.run("UPDATE orders SET status = 'cancelled', cancel_reason = ?, updated_at = ? WHERE id = ?", String(reason).trim(), now, orderRow.id);

  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'ORDER_CANCELLED',
    entityType: 'order',
    entityId: orderRow.id,
    oldValue: { status: orderRow.status },
    newValue: { status: 'cancelled' },
    reason: String(reason).trim(),
    ip: req.clientIp
  });

  const { tests, packages } = await loadFullCatalog();
  res.json({ success: true, order: await hydrateOrder(await db.get('SELECT * FROM orders WHERE id = ?', orderRow.id), tests, packages) });
});

// POST /api/orders/:id/refund - استرداد مالي كلي أو جزئي مرتبط بالخزينة
router.post('/:id/refund', authenticateToken, requirePermission('refund_payment', 'إصدار مرتجع واسترداد مالي'), async (req, res) => {
  const orderRow = await db.get('SELECT * FROM orders WHERE id = ?', req.params.id);
  if (!orderRow) return res.status(404).json({ error: 'الطلب غير موجود.' });

  const { amount, reason, method = 'cash' } = req.body || {};
  const refundAmt = LabTotals.round2(amount);
  if (isNaN(refundAmt) || refundAmt <= 0) {
    return res.status(400).json({ error: 'يرجى إدخال مبلغ استرداد أكبر من صفر.' });
  }
  if (!reason || String(reason).trim().length < 3) {
    return res.status(400).json({ error: 'يرجى كتابة سبب الاسترداد المالي.' });
  }

  const { tests, packages } = await loadFullCatalog();
  const hydrated = await hydrateOrder(orderRow, tests, packages);
  if (refundAmt > hydrated.netPaid + 0.01) {
    return res.status(400).json({
      error: `مبلغ الاسترداد (${refundAmt} ج.م) يتجاوز صافي المبلغ المدفوع فعلياً (${hydrated.netPaid} ج.م).`
    });
  }

  const now = new Date().toISOString();
  const refundId = `REF-${Date.now()}`;
  await db.run(`
    INSERT INTO payments (id, order_id, type, amount, tendered_amount, change_amount, method, reason, created_by, created_at)
    VALUES (?, ?, 'refund', ?, NULL, 0, ?, ?, ?, ?)
  `, refundId, orderRow.id, refundAmt, method, String(reason).trim(), req.user.name, now);

  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'ORDER_REFUNDED',
    entityType: 'order',
    entityId: orderRow.id,
    oldValue: { netPaid: hydrated.netPaid },
    newValue: { refundId, refundAmount: refundAmt, method },
    reason: String(reason).trim(),
    ip: req.clientIp
  });

  const updated = await hydrateOrder(await db.get('SELECT * FROM orders WHERE id = ?', orderRow.id), tests, packages);
  res.json({ success: true, refundId, refundAmount: refundAmt, order: updated });
});

// GET /api/orders/:id/pdf - توليد ملف PDF حقيقي للتقرير المعتمد فقط
router.get('/:id/pdf', authenticateToken, async (req, res) => {
  try {
    const orderRow = await db.get('SELECT * FROM orders WHERE id = ?', req.params.id);
    if (!orderRow) return res.status(404).json({ error: 'الطلب غير موجود.' });
    if (orderRow.status !== 'validated') {
      return res.status(400).json({ error: 'لا يمكن تحميل PDF لتقرير غير معتمد. يرجى اعتماد النتائج أولاً.' });
    }

    const { tests, packages } = await loadFullCatalog();
    const order = await hydrateOrder(orderRow, tests, packages);
    const pRow = await db.get('SELECT * FROM patients WHERE id = ?', order.patientId);
    const patient = pRow ? {
      id: pRow.id,
      name: pRow.name,
      age: pRow.age,
      ageUnit: pRow.age_unit || 'years',
      gender: pRow.gender,
      isPregnant: pRow.is_pregnant === 1
    } : null;
    const lab = await getSetting('labProfile', {});
    const code = order.verificationHash || order.id;
    const verifyUrl = `${req.protocol}://${req.get('host')}/?verify=${encodeURIComponent(code)}`;

    const pdfBuffer = await generateReportPdf(order, patient, lab, tests, verifyUrl);

    await logAudit({
      userId: req.user.id,
      userName: req.user.name,
      actionType: 'REPORT_PDF_DOWNLOADED',
      entityType: 'order',
      entityId: order.id,
      newValue: { barcode: order.barcode },
      ip: req.clientIp
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="report-${order.barcode}.pdf"`);
    res.send(pdfBuffer);
  } catch (err) {
    console.error('PDF generation error:', err);
    res.status(500).json({ error: 'تعذر توليد ملف PDF للتقرير الطبي.' });
  }
});

// GET /api/orders/:id/qr - صورة QR للتحقق من التقرير
router.get('/:id/qr', async (req, res) => {
  try {
    const orderRow = await db.get('SELECT id, barcode, status, verification_hash FROM orders WHERE id = ?', req.params.id);
    if (!orderRow) return res.status(404).send('Not found');
    const code = orderRow.verification_hash || orderRow.id;
    const verifyUrl = `${req.protocol}://${req.get('host')}/?verify=${encodeURIComponent(code)}`;
    const png = await QRCode.toBuffer(verifyUrl, { width: 140, margin: 1 });
    res.setHeader('Content-Type', 'image/png');
    res.send(png);
  } catch (_) {
    res.status(500).send('QR error');
  }
});

// POST /api/orders/:id/home-status - تحديث حالة السحب المنزلي وتعيين الفاحص
router.post('/:id/home-status', authenticateToken, requirePermission('manage_home_collection', 'إدارة السحب المنزلي'), async (req, res) => {
  const orderRow = await db.get('SELECT * FROM orders WHERE id = ?', req.params.id);
  if (!orderRow) return res.status(404).json({ error: 'الطلب غير موجود.' });
  if (!orderRow.home_collection) return res.status(400).json({ error: 'هذا الطلب ليس سحباً منزلياً.' });

  const { homeStatus, collectorId } = req.body || {};
  const allowed = ['assigned', 'collected', 'delivered'];
  if (homeStatus && !allowed.includes(homeStatus)) {
    return res.status(400).json({ error: 'حالة السحب المنزلي غير صالحة.' });
  }

  const nextStatus = homeStatus || orderRow.home_status || 'assigned';
  const nextCollector = collectorId !== undefined ? collectorId : orderRow.collector_id;
  const now = new Date().toISOString();
  await db.run('UPDATE orders SET home_status = ?, collector_id = ?, updated_at = ? WHERE id = ?',
    nextStatus, nextCollector, now, orderRow.id);

  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'HOME_COLLECTION_UPDATED',
    entityType: 'order',
    entityId: orderRow.id,
    oldValue: { homeStatus: orderRow.home_status, collectorId: orderRow.collector_id },
    newValue: { homeStatus: nextStatus, collectorId: nextCollector },
    ip: req.clientIp
  });

  const { tests, packages } = await loadFullCatalog();
  res.json({ success: true, order: await hydrateOrder(await db.get('SELECT * FROM orders WHERE id = ?', orderRow.id), tests, packages) });
});

module.exports = router;
