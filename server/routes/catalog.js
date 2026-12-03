const express = require('express');
const { db, logAudit } = require('../db');
const { authenticateToken, requirePermission } = require('../middleware/auth');

const router = express.Router();

// POST /api/catalog/tests
router.post('/tests', authenticateToken, requirePermission('manage_catalog', 'إضافة تحليل جديد'), async (req, res) => {
  const { code, nameAr, nameEn, category, tube, price, resultType = 'numeric', choiceOptions = null, normalChoice = 'سلبي', parameters = [] } = req.body || {};
  const cleanCode = String(code || '').trim().toUpperCase();
  const cleanNameAr = String(nameAr || '').trim();

  if (!cleanCode || !cleanNameAr) {
    return res.status(400).json({ error: 'يرجى إدخال كود التحليل والاسم بالعربية.' });
  }
  if (Number(price) < 0 || isNaN(Number(price))) {
    return res.status(400).json({ error: 'السعر يجب أن يكون رقماً غير سالب.' });
  }
  const dup = await db.get('SELECT id FROM test_catalog WHERE UPPER(code) = ?', cleanCode);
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

  try {
    await db.transaction(async (tx) => {
      await tx.run(`
        INSERT INTO test_catalog (id, code, name_ar, name_en, category, tube, price, result_type, choice_options, normal_choice, is_active, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
      `,
        id, cleanCode, cleanNameAr, String(nameEn || cleanNameAr).trim(), category || 'عام',
        tube || 'Serum', Number(price) || 0, resultType,
        choiceOptions ? JSON.stringify(choiceOptions) : null, normalChoice || null, now
      );

      for (let idx = 0; idx < parameters.length; idx++) {
        const p = parameters[idx];
        await tx.run(`
          INSERT INTO test_parameters (test_id, param_key, name, unit, min_val, max_val, female_min, female_max, plausible_min, plausible_max, critical_low, critical_high, precision_digits, sort_order)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
          id, p.key || `p_${idx + 1}`, p.name || cleanNameAr, p.unit || '',
          p.min ?? null, p.max ?? null, p.femaleMin ?? null, p.femaleMax ?? null,
          p.plausibleMin ?? null, p.plausibleMax ?? null,
          p.criticalLow ?? null, p.criticalHigh ?? null,
          p.precision ?? 1, idx
        );
      }
    });
  } catch (err) {
    return res.status(500).json({ error: 'تعذر إضافة التحليل: ' + err.message });
  }

  await logAudit({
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
router.put('/tests/:id', authenticateToken, requirePermission('manage_catalog', 'تعديل تحليل وأسعار'), async (req, res) => {
  const existing = await db.get('SELECT * FROM test_catalog WHERE id = ?', req.params.id);
  if (!existing) return res.status(404).json({ error: 'التحليل غير موجود.' });

  const { code, nameAr, nameEn, category, tube, price, resultType, choiceOptions, normalChoice, isActive, parameters } = req.body || {};
  const nextCode = code ? String(code).trim().toUpperCase() : existing.code;

  if (nextCode !== existing.code) {
    const dup = await db.get('SELECT id FROM test_catalog WHERE UPPER(code) = ? AND id != ?', nextCode, existing.id);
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

  try {
    await db.transaction(async (tx) => {
      await tx.run(`
        UPDATE test_catalog SET
          code = ?, name_ar = ?, name_en = ?, category = ?, tube = ?, price = ?,
          result_type = ?, choice_options = ?, normal_choice = ?, is_active = ?
        WHERE id = ?
      `,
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
        await tx.run('DELETE FROM test_parameters WHERE test_id = ?', existing.id);
        for (let idx = 0; idx < parameters.length; idx++) {
          const p = parameters[idx];
          await tx.run(`
            INSERT INTO test_parameters (test_id, param_key, name, unit, min_val, max_val, female_min, female_max, plausible_min, plausible_max, critical_low, critical_high, precision_digits, sort_order)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `,
            existing.id, p.key || `p_${idx + 1}`, p.name, p.unit || '',
            p.min === '' ? null : (p.min ?? null), p.max === '' ? null : (p.max ?? null),
            p.femaleMin === '' ? null : (p.femaleMin ?? null), p.femaleMax === '' ? null : (p.femaleMax ?? null),
            p.plausibleMin === '' ? null : (p.plausibleMin ?? null), p.plausibleMax === '' ? null : (p.plausibleMax ?? null),
            p.criticalLow === '' ? null : (p.criticalLow ?? null), p.criticalHigh === '' ? null : (p.criticalHigh ?? null),
            p.precision ?? 1, idx
          );
        }
      }
    });
  } catch (err) {
    return res.status(500).json({ error: 'تعذر تحديث التحليل: ' + err.message });
  }

  await logAudit({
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

// DELETE /api/catalog/tests/:id - أرشفة تحليل (soft delete): يختفي من الحجوزات الجديدة وتبقى الزيارات القديمة سليمة
router.delete('/tests/:id', authenticateToken, requirePermission('manage_catalog', 'حذف أو أرشفة تحليل'), async (req, res) => {
  const existing = await db.get('SELECT * FROM test_catalog WHERE id = ?', req.params.id);
  if (!existing) return res.status(404).json({ error: 'التحليل غير موجود.' });
  if (existing.is_active === 0) {
    return res.status(400).json({ error: 'هذا التحليل مؤرشف بالفعل.' });
  }

  await db.run('UPDATE test_catalog SET is_active = 0 WHERE id = ?', existing.id);
  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'TEST_ARCHIVED',
    entityType: 'test',
    entityId: existing.id,
    oldValue: { code: existing.code, nameAr: existing.name_ar, price: existing.price, isActive: 1 },
    newValue: { isActive: 0 },
    reason: 'أرشفة (حذف ظاهري) - يبقى في الزيارات القديمة ويختفي من الحجوزات الجديدة',
    ip: req.clientIp
  });

  res.json({ success: true, archived: true });
});

// POST /api/catalog/tests/:id/restore - استرجاع تحليل مؤرشف
router.post('/tests/:id/restore', authenticateToken, requirePermission('manage_catalog', 'استرجاع تحليل مؤرشف'), async (req, res) => {
  const existing = await db.get('SELECT * FROM test_catalog WHERE id = ?', req.params.id);
  if (!existing) return res.status(404).json({ error: 'التحليل غير موجود.' });
  if (existing.is_active === 1) {
    return res.status(400).json({ error: 'هذا التحليل نشط بالفعل.' });
  }

  await db.run('UPDATE test_catalog SET is_active = 1 WHERE id = ?', existing.id);
  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'TEST_RESTORED',
    entityType: 'test',
    entityId: existing.id,
    oldValue: { isActive: 0 },
    newValue: { code: existing.code, nameAr: existing.name_ar, isActive: 1 },
    ip: req.clientIp
  });

  res.json({ success: true });
});

// POST /api/catalog/import - استيراد قائمة تحاليل من ملف CSV (الأعمدة: name_ar, name_en, price, واختيارياً code, category, tube)
router.post('/import', authenticateToken, requirePermission('manage_catalog', 'استيراد قائمة تحاليل من CSV'), async (req, res) => {
  const csvText = String((req.body && req.body.csv) || '');
  if (!csvText.trim()) {
    return res.status(400).json({ error: 'لم يتم إرسال محتوى ملف CSV.' });
  }

  const parseCsvLine = (line) => {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"') {
          if (line[i + 1] === '"') { cur += '"'; i++; } else { inQuotes = false; }
        } else cur += ch;
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        out.push(cur.trim()); cur = '';
      } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };

  const lines = csvText.replace(/^\uFEFF/, '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length === 0) return res.status(400).json({ error: 'ملف CSV فارغ.' });

  const header = parseCsvLine(lines[0]).map(h => h.toLowerCase());
  const col = (names) => names.map(n => header.indexOf(n)).find(i => i >= 0);
  const iNameAr = col(['name_ar', 'الاسم بالعربية', 'الاسم']);
  const iNameEn = col(['name_en', 'الاسم بالإنجليزية', 'code_name']);
  const iPrice = col(['price', 'السعر']);
  const iCode = col(['code', 'الكود']);
  const iCategory = col(['category', 'القسم']);
  const iTube = col(['tube', 'العينة', 'أنبوبة']);

  if (iNameAr === undefined || iPrice === undefined) {
    return res.status(400).json({
      error: 'صيغة الملف غير صحيحة. الأعمدة المطلوبة في أول سطر: name_ar, name_en, price (ويمكن إضافة code, category, tube).'
    });
  }

  let created = 0;
  let updated = 0;
  const errors = [];
  const now = new Date().toISOString();

  for (let li = 1; li < lines.length; li++) {
    const cells = parseCsvLine(lines[li]);
    const nameAr = (cells[iNameAr] || '').trim();
    const nameEn = iNameEn !== undefined ? (cells[iNameEn] || '').trim() : '';
    const price = Number((cells[iPrice] || '').replace(/[^0-9.]/g, ''));
    const rowNo = li + 1;

    if (!nameAr) { errors.push(`سطر ${rowNo}: اسم التحليل فارغ.`); continue; }
    if (isNaN(price) || price < 0) { errors.push(`سطر ${rowNo} (${nameAr}): سعر غير صالح.`); continue; }

    const code = (iCode !== undefined && cells[iCode])
      ? String(cells[iCode]).trim().toUpperCase()
      : (nameEn || nameAr).replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 16) || `T${rowNo}`;
    const category = (iCategory !== undefined && cells[iCategory]) ? cells[iCategory].trim() : 'عام';
    const tube = (iTube !== undefined && cells[iTube]) ? cells[iTube].trim() : 'Serum';

    try {
      const dup = await db.get('SELECT id, is_active FROM test_catalog WHERE UPPER(code) = ?', code);
      if (dup) {
        await db.run('UPDATE test_catalog SET name_ar = ?, name_en = ?, category = ?, tube = ?, price = ?, is_active = 1 WHERE id = ?',
          nameAr, nameEn || nameAr, category, tube, price, dup.id);
        updated++;
      } else {
        const id = `test-${code.toLowerCase().replace(/[^a-z0-9]/g, '') || 'csv'}-${Date.now().toString(36)}${li}`;
        await db.run(`
          INSERT INTO test_catalog (id, code, name_ar, name_en, category, tube, price, result_type, choice_options, normal_choice, is_active, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'numeric', NULL, NULL, 1, ?)
        `, id, code, nameAr, nameEn || nameAr, category, tube, price, now);
        created++;
      }
    } catch (err) {
      errors.push(`سطر ${rowNo} (${nameAr}): ${err.message}`);
    }
  }

  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'CATALOG_IMPORTED',
    entityType: 'test',
    entityId: 'csv-import',
    newValue: { created, updated, errorCount: errors.length },
    ip: req.clientIp
  });

  res.json({ success: true, created, updated, errors });
});

// POST /api/catalog/packages
router.post('/packages', authenticateToken, requirePermission('manage_catalog', 'إضافة باقة فحوصات'), async (req, res) => {
  const { nameAr, nameEn = '', description = '', price, testIds = [] } = req.body || {};
  if (!nameAr || !Array.isArray(testIds) || testIds.length === 0) {
    return res.status(400).json({ error: 'يرجى إدخال اسم الباقة واختيار تحليل واحد على الأقل.' });
  }
  const id = `pkg-${Date.now()}`;
  await db.run('INSERT INTO packages (id, name_ar, name_en, description, price, active, test_ids) VALUES (?, ?, ?, ?, ?, 1, ?)',
    id, String(nameAr).trim(), String(nameEn).trim(), String(description).trim(), Number(price) || 0, JSON.stringify(testIds));
  await logAudit({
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

// PUT /api/catalog/packages/:id - تعديل باقة
router.put('/packages/:id', authenticateToken, requirePermission('manage_catalog', 'تعديل باقة فحوصات'), async (req, res) => {
  const existing = await db.get('SELECT * FROM packages WHERE id = ?', req.params.id);
  if (!existing) return res.status(404).json({ error: 'الباقة غير موجودة.' });

  const { nameAr, nameEn, description, price, testIds, active } = req.body || {};
  const nextTestIds = Array.isArray(testIds) ? testIds : JSON.parse(existing.test_ids || '[]');
  if (nextTestIds.length === 0) {
    return res.status(400).json({ error: 'يجب أن تحتوي الباقة على تحليل واحد على الأقل.' });
  }
  const nextPrice = price !== undefined ? Number(price) : existing.price;
  if (isNaN(nextPrice) || nextPrice < 0) {
    return res.status(400).json({ error: 'سعر الباقة غير صالح.' });
  }

  await db.run('UPDATE packages SET name_ar = ?, name_en = ?, description = ?, price = ?, active = ?, test_ids = ? WHERE id = ?',
    nameAr !== undefined ? String(nameAr).trim() : existing.name_ar,
    nameEn !== undefined ? String(nameEn).trim() : existing.name_en,
    description !== undefined ? String(description).trim() : existing.description,
    nextPrice,
    active !== undefined ? (active ? 1 : 0) : existing.active,
    JSON.stringify(nextTestIds),
    existing.id
  );

  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'PACKAGE_UPDATED',
    entityType: 'package',
    entityId: existing.id,
    oldValue: { nameAr: existing.name_ar, price: existing.price, active: existing.active },
    newValue: { nameAr: nameAr || existing.name_ar, price: nextPrice, active: active !== undefined ? (active ? 1 : 0) : existing.active },
    ip: req.clientIp
  });

  res.json({ success: true });
});

// DELETE /api/catalog/packages/:id - تعطيل باقة (إخفاء من الحجوزات الجديدة مع بقاء السجلات القديمة)
router.delete('/packages/:id', authenticateToken, requirePermission('manage_catalog', 'حذف أو تعطيل باقة'), async (req, res) => {
  const existing = await db.get('SELECT * FROM packages WHERE id = ?', req.params.id);
  if (!existing) return res.status(404).json({ error: 'الباقة غير موجودة.' });

  await db.run('UPDATE packages SET active = 0 WHERE id = ?', existing.id);
  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'PACKAGE_DEACTIVATED',
    entityType: 'package',
    entityId: existing.id,
    oldValue: { nameAr: existing.name_ar, price: existing.price, active: existing.active },
    newValue: { active: 0 },
    ip: req.clientIp
  });

  res.json({ success: true, deactivated: true });
});

module.exports = router;
