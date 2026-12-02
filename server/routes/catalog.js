const express = require('express');
const { db, logAudit } = require('../db');
const { authenticateToken, requirePermission } = require('../middleware/auth');

const router = express.Router();

// POST /api/catalog/tests
router.post('/tests', authenticateToken, requirePermission('manage_catalog', 'إضافة تحليل جديد'), (req, res) => {
  const { code, nameAr, nameEn, category, tube, price, resultType = 'numeric', choiceOptions = null, normalChoice = 'سلبي', parameters = [] } = req.body || {};
  const cleanCode = String(code || '').trim().toUpperCase();
  const cleanNameAr = String(nameAr || '').trim();

  if (!cleanCode || !cleanNameAr) {
    return res.status(400).json({ error: 'يرجى إدخال كود التحليل والاسم بالعربية.' });
  }
  if (Number(price) < 0 || isNaN(Number(price))) {
    return res.status(400).json({ error: 'السعر يجب أن يكون رقماً غير سالب.' });
  }
  const dup = db.prepare('SELECT id FROM test_catalog WHERE UPPER(code) = ?').get(cleanCode);
  if (dup) {
    return res.status(409).json({ error: `كود التحليل "${cleanCode}" مستخدم بالفعل في الدليل.` });
  }

  for (const p of parameters) {
    if (resultType === 'numeric' && p.min !== null && p.min !== undefined && p.min !== '' && p.max !== null && p.max !== undefined && p.max !== '') {
      if (Number(p.min) >= Number(p.max)) {
        return res.status(400).json({ error: `المدى المرجعي للمعامل "${p.name}" غير صحيح: الحد الأدنى يجب أن يكون أقل من الحد الأقصى.` });
      }
    }
  }

  const id = `test-${cleanCode.toLowerCase().replace(/[^a-z0-9]/g, '')}-${Date.now().toString().slice(-4)}`;
  const now = new Date().toISOString();

  db.exec('BEGIN');
  try {
    db.prepare(`
      INSERT INTO test_catalog (id, code, name_ar, name_en, category, tube, price, result_type, choice_options, normal_choice, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      id, cleanCode, cleanNameAr, String(nameEn || cleanNameAr).trim(), category || 'عام',
      tube || 'Serum', Number(price) || 0, resultType,
      choiceOptions ? JSON.stringify(choiceOptions) : null, normalChoice || null, now
    );

    const insP = db.prepare(`
      INSERT INTO test_parameters (test_id, param_key, name, unit, min_val, max_val, female_min, female_max, plausible_min, plausible_max, critical_low, critical_high, precision_digits, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    parameters.forEach((p, idx) => {
      insP.run(
        id, p.key || `p_${idx + 1}`, p.name || cleanNameAr, p.unit || '',
        p.min ?? null, p.max ?? null, p.femaleMin ?? null, p.femaleMax ?? null,
        p.plausibleMin ?? null, p.plausibleMax ?? null,
        p.criticalLow ?? null, p.criticalHigh ?? null,
        p.precision ?? 1, idx
      );
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: 'تعذر إضافة التحليل: ' + err.message });
  }

  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'TEST_CREATED',
    entityType: 'test',
    entityId: id,
    newValue: { code: cleanCode, nameAr: cleanNameAr, price: Number(price) || 0 },
    ip: req.clientIp
  });

  res.status(201).json({ success: true, id });
});

// PUT /api/catalog/tests/:id
router.put('/tests/:id', authenticateToken, requirePermission('manage_catalog', 'تعديل تحليل وأسعار'), (req, res) => {
  const existing = db.prepare('SELECT * FROM test_catalog WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'التحليل غير موجود.' });

  const { code, nameAr, nameEn, category, tube, price, resultType, choiceOptions, normalChoice, isActive, parameters } = req.body || {};
  const nextCode = code ? String(code).trim().toUpperCase() : existing.code;

  if (nextCode !== existing.code) {
    const dup = db.prepare('SELECT id FROM test_catalog WHERE UPPER(code) = ? AND id != ?').get(nextCode, existing.id);
    if (dup) return res.status(409).json({ error: `كود التحليل "${nextCode}" مستخدم لتحليل آخر.` });
  }

  const nextPrice = price !== undefined ? Number(price) : existing.price;
  if (nextPrice < 0 || isNaN(nextPrice)) {
    return res.status(400).json({ error: 'السعر غير صالح.' });
  }

  const rType = resultType || existing.result_type;
  if (Array.isArray(parameters)) {
    for (const p of parameters) {
      if (rType === 'numeric' && p.min !== null && p.min !== undefined && p.min !== '' && p.max !== null && p.max !== undefined && p.max !== '') {
        if (Number(p.min) >= Number(p.max)) {
          return res.status(400).json({ error: `المدى المرجعي للمعامل "${p.name}" غير صحيح: الحد الأدنى (${p.min}) يجب أن يكون أقل من الحد الأقصى (${p.max}).` });
        }
      }
    }
  }

  db.exec('BEGIN');
  try {
    db.prepare(`
      UPDATE test_catalog SET
        code = ?, name_ar = ?, name_en = ?, category = ?, tube = ?, price = ?,
        result_type = ?, choice_options = ?, normal_choice = ?, is_active = ?
      WHERE id = ?
    `).run(
      nextCode,
      nameAr !== undefined ? String(nameAr).trim() : existing.name_ar,
      nameEn !== undefined ? String(nameEn).trim() : existing.name_en,
      category !== undefined ? category : existing.category,
      tube !== undefined ? tube : existing.tube,
      nextPrice,
      rType,
      choiceOptions !== undefined ? JSON.stringify(choiceOptions) : existing.choice_options,
      normalChoice !== undefined ? normalChoice : existing.normal_choice,
      isActive !== undefined ? (isActive ? 1 : 0) : existing.is_active,
      existing.id
    );

    if (Array.isArray(parameters)) {
      db.prepare('DELETE FROM test_parameters WHERE test_id = ?').run(existing.id);
      const insP = db.prepare(`
        INSERT INTO test_parameters (test_id, param_key, name, unit, min_val, max_val, female_min, female_max, plausible_min, plausible_max, critical_low, critical_high, precision_digits, sort_order)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      parameters.forEach((p, idx) => {
        insP.run(
          existing.id, p.key || `p_${idx + 1}`, p.name, p.unit || '',
          p.min === '' ? null : (p.min ?? null), p.max === '' ? null : (p.max ?? null),
          p.femaleMin === '' ? null : (p.femaleMin ?? null), p.femaleMax === '' ? null : (p.femaleMax ?? null),
          p.plausibleMin === '' ? null : (p.plausibleMin ?? null), p.plausibleMax === '' ? null : (p.plausibleMax ?? null),
          p.criticalLow === '' ? null : (p.criticalLow ?? null), p.criticalHigh === '' ? null : (p.criticalHigh ?? null),
          p.precision ?? 1, idx
        );
      });
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: 'تعذر تحديث التحليل: ' + err.message });
  }

  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'TEST_UPDATED',
    entityType: 'test',
    entityId: existing.id,
    oldValue: { code: existing.code, nameAr: existing.name_ar, price: existing.price },
    newValue: { code: nextCode, nameAr: nameAr || existing.name_ar, price: nextPrice },
    ip: req.clientIp
  });

  res.json({ success: true });
});

// DELETE /api/catalog/tests/:id
router.delete('/tests/:id', authenticateToken, requirePermission('manage_catalog', 'حذف أو أرشفة تحليل'), (req, res) => {
  const existing = db.prepare('SELECT * FROM test_catalog WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'التحليل غير موجود.' });

  const inPackages = db.prepare('SELECT name_ar, test_ids FROM packages').all().some(p => {
    try { return JSON.parse(p.test_ids).includes(existing.id); } catch { return false; }
  });
  const inOrders = db.prepare('SELECT 1 FROM orders WHERE tests_requested LIKE ? LIMIT 1').get(`%${existing.id}%`);

  if (inPackages || inOrders) {
    return res.status(409).json({
      canArchive: true,
      error: 'لا يمكن حذف هذا التحليل لارتباطه بطلبات مرضى سابقة أو باقات قائمة. يمكنك أرشفته لإخفائه من الحجز الجديد دون كسر السجلات القديمة.'
    });
  }

  db.prepare('DELETE FROM test_catalog WHERE id = ?').run(existing.id);
  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'TEST_DELETED',
    entityType: 'test',
    entityId: existing.id,
    oldValue: { code: existing.code, nameAr: existing.name_ar, price: existing.price },
    ip: req.clientIp
  });

  res.json({ success: true });
});

// POST /api/catalog/packages
router.post('/packages', authenticateToken, requirePermission('manage_catalog', 'إضافة باقة فحوصات'), (req, res) => {
  const { nameAr, nameEn = '', description = '', price, testIds = [] } = req.body || {};
  if (!nameAr || !Array.isArray(testIds) || testIds.length === 0) {
    return res.status(400).json({ error: 'يرجى إدخال اسم الباقة واختيار تحليل واحد على الأقل.' });
  }
  const id = `pkg-${Date.now()}`;
  db.prepare('INSERT INTO packages (id, name_ar, name_en, description, price, active, test_ids) VALUES (?, ?, ?, ?, ?, 1, ?)').run(
    id, String(nameAr).trim(), String(nameEn).trim(), String(description).trim(), Number(price) || 0, JSON.stringify(testIds)
  );
  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'PACKAGE_CREATED',
    entityType: 'package',
    entityId: id,
    newValue: { nameAr, price, testIds },
    ip: req.clientIp
  });
  res.status(201).json({ success: true, id });
});

module.exports = router;
