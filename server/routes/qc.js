const express = require('express');
const { db, logAudit } = require('../db');
const { authenticateToken, requirePermission } = require('../middleware/auth');

const router = express.Router();

function parseDelimitedText(text, delimiter = ',') {
  const sep = delimiter === '\\t' || delimiter === 'tab' ? '\t' : delimiter;
  const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) return { headers: [], rows: [] };
  const headers = lines[0].split(sep).map(h => h.trim().replace(/^"|"$/g, ''));
  const rows = lines.slice(1).map(line => {
    const cells = line.split(sep).map(c => c.trim().replace(/^"|"$/g, ''));
    const obj = {};
    headers.forEach((h, i) => { obj[h] = cells[i] !== undefined ? cells[i] : ''; });
    return obj;
  });
  return { headers, rows };
}

// ==========================================
// إعدادات ربط ملفات الأجهزة (Analyzer Mappings)
// ==========================================
router.get('/mappings', authenticateToken, requirePermission('view_qc', 'عرض إعدادات ربط الأجهزة'), async (req, res) => {
  const rows = (await db.all('SELECT * FROM analyzer_mappings ORDER BY updated_at DESC')).map(m => ({
    ...m,
    mapping: JSON.parse(m.mapping_json || '{}')
  }));
  res.json({ mappings: rows });
});

router.post('/mappings', authenticateToken, requirePermission('manage_qc', 'حفظ إعدادات ربط جهاز التحليل'), async (req, res) => {
  const { deviceName, barcodeCol, testCodeCol, valueCol, delimiter = ',' } = req.body || {};
  if (!deviceName || !barcodeCol || !testCodeCol || !valueCol) {
    return res.status(400).json({ error: 'يرجى تحديد اسم الجهاز وأسماء الأعمدة الثلاثة (الباركود، كود التحليل، النتيجة).' });
  }
  const id = `MAP-${String(deviceName).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const now = new Date().toISOString();
  const mappingObj = { barcodeCol: barcodeCol.trim(), testCodeCol: testCodeCol.trim(), valueCol: valueCol.trim(), delimiter };
  await db.run(`
    INSERT INTO analyzer_mappings (id, device_name, mapping_json, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET device_name = excluded.device_name, mapping_json = excluded.mapping_json, updated_at = excluded.updated_at
  `, id, String(deviceName).trim(), JSON.stringify(mappingObj), now);

  res.json({ success: true, id, mapping: mappingObj });
});

// ==========================================
// معاينة وتأكيد استيراد CSV/TSV من الأجهزة (مسودات فقط)
// ==========================================
router.post('/import-preview', authenticateToken, requirePermission('manage_qc', 'معاينة استيراد نتائج الأجهزة'), async (req, res) => {
  const { csvText, barcodeCol = 'barcode', testCodeCol = 'test_code', valueCol = 'value', delimiter = ',' } = req.body || {};
  const { headers, rows } = parseDelimitedText(csvText, delimiter);
  if (headers.length === 0 || rows.length === 0) {
    return res.status(400).json({ error: 'الملف فارغ أو لا يحتوي على صفوف بيانات صالحة.' });
  }
  if (!headers.includes(barcodeCol) || !headers.includes(testCodeCol) || !headers.includes(valueCol)) {
    return res.status(400).json({ error: `الأعمدة المحددة غير موجودة في الملف. الأعمدة المتاحة: ${headers.join(' | ')}` });
  }

  const orders = await db.all("SELECT id, barcode, status, tests_requested FROM orders WHERE status != 'cancelled'");
  const samples = await db.all('SELECT order_id, barcode FROM samples');
  const tests = await db.all('SELECT id, code, name_ar FROM test_catalog');
  const params = await db.all('SELECT test_id, param_key, name FROM test_parameters');

  const matched = [];
  const unmatched = [];

  rows.forEach((row, idx) => {
    const rawBarcode = String(row[barcodeCol] || '').trim();
    const rawCode = String(row[testCodeCol] || '').trim().toUpperCase();
    const rawVal = String(row[valueCol] || '').trim();

    if (!rawBarcode || !rawCode || rawVal === '') {
      unmatched.push({ line: idx + 2, barcode: rawBarcode, testCode: rawCode, value: rawVal, reason: 'بيانات ناقصة' });
      return;
    }

    let order = orders.find(o => o.barcode === rawBarcode || o.id === rawBarcode);
    if (!order) {
      const smp = samples.find(s => s.barcode === rawBarcode);
      if (smp) order = orders.find(o => o.id === smp.order_id);
    }
    if (!order) {
      unmatched.push({ line: idx + 2, barcode: rawBarcode, testCode: rawCode, value: rawVal, reason: 'باركود العينة غير موجود' });
      return;
    }
    if (order.status === 'validated') {
      unmatched.push({ line: idx + 2, barcode: rawBarcode, testCode: rawCode, value: rawVal, reason: 'الطلب معتمد ومقفل بالفعل' });
      return;
    }

    // مطابقة كود التحليل أو كود المتغير داخل التحاليل المطلوبة
    const reqTests = JSON.parse(order.tests_requested || '[]');
    let targetTestId = null;
    let targetParamKey = null;

    const directParam = params.find(p => p.param_key.toUpperCase() === rawCode && reqTests.includes(p.test_id));
    if (directParam) {
      targetTestId = directParam.test_id;
      targetParamKey = directParam.param_key;
    } else {
      const directTest = tests.find(t => t.code.toUpperCase() === rawCode && reqTests.includes(t.id));
      if (directTest) {
        targetTestId = directTest.id;
        const firstP = params.find(p => p.test_id === directTest.id);
        targetParamKey = firstP ? firstP.param_key : 'result';
      }
    }

    if (!targetTestId) {
      unmatched.push({ line: idx + 2, barcode: rawBarcode, testCode: rawCode, value: rawVal, reason: 'كود التحليل غير مطلوب في هذا الطلب' });
      return;
    }

    matched.push({
      line: idx + 2,
      orderId: order.id,
      barcode: rawBarcode,
      testId: targetTestId,
      paramKey: targetParamKey,
      testCode: rawCode,
      value: rawVal
    });
  });

  res.json({ matched, unmatched });
});

router.post('/import-confirm', authenticateToken, requirePermission('manage_qc', 'تأكيد استيراد نتائج الأجهزة كمسودة'), async (req, res) => {
  const { items = [], deviceName = 'Analyzer CSV' } = req.body || {};
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'لا توجد صفوف مطابقة للاستيراد.' });
  }

  const now = new Date().toISOString();
  let savedCount = 0;
  try {
    await db.transaction(async (tx) => {
      const touchedOrders = new Set();
      for (const it of items) {
        const ord = await tx.get('SELECT id, status FROM orders WHERE id = ?', it.orderId);
        if (!ord || ord.status === 'validated' || ord.status === 'cancelled') continue;
        await tx.run(`
          INSERT INTO order_results (order_id, test_id, param_key, value, entered_by, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(order_id, test_id, param_key) DO UPDATE SET
            value = excluded.value, entered_by = excluded.entered_by, updated_at = excluded.updated_at
        `, ord.id, it.testId, it.paramKey, String(it.value), `${req.user.name} (${deviceName})`, now);
        touchedOrders.add(ord.id);
        savedCount++;
      }
      for (const oid of touchedOrders) {
        await tx.run("UPDATE orders SET status = CASE WHEN status = 'pending' THEN 'completed' ELSE status END, updated_at = ? WHERE id = ?", now, oid);
      }
    });
  } catch (err) {
    return res.status(500).json({ error: 'تعذر حفظ النتائج المستوردة: ' + err.message });
  }

  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'ANALYZER_CSV_IMPORTED',
    entityType: 'qc_import',
    entityId: deviceName,
    newValue: { savedCount, deviceName },
    ip: req.clientIp
  });

  res.json({ success: true, savedCount });
});

// ==========================================
// سجل مراقبة الجودة (Levey-Jennings QC)
// ==========================================
router.get('/logs', authenticateToken, requirePermission('view_qc', 'عرض قراءات مراقبة الجودة'), async (req, res) => {
  const { testId, paramKey } = req.query;
  let sql = 'SELECT * FROM qc_logs WHERE 1=1';
  const args = [];
  if (testId) { sql += ' AND test_id = ?'; args.push(testId); }
  if (paramKey) { sql += ' AND param_key = ?'; args.push(paramKey); }
  sql += ' ORDER BY control_date ASC, created_at ASC';
  const logs = (await db.all(sql, ...args)).map(l => {
    const z = l.sd > 0 ? Number(((l.value - l.mean) / l.sd).toFixed(2)) : 0;
    return { ...l, zScore: z, outOf2SD: Math.abs(z) > 2, outOf3SD: Math.abs(z) > 3 };
  });
  res.json({ logs });
});

router.post('/logs', authenticateToken, requirePermission('manage_qc', 'تسجيل قراءة مراقبة الجودة'), async (req, res) => {
  const { testId, paramKey, controlName = 'Normal Control', controlDate, value, mean, sd } = req.body || {};
  const val = Number(value);
  const m = Number(mean);
  const s = Number(sd);
  if (!testId || !paramKey || !controlDate || isNaN(val) || isNaN(m) || isNaN(s) || s <= 0) {
    return res.status(400).json({ error: 'يرجى إدخال التحليل والتاريخ والقيمة والمتوسط والانحراف المعياري (SD > 0).' });
  }

  const id = `QC-${Date.now()}-${Math.floor(Math.random() * 100)}`;
  const now = new Date().toISOString();
  await db.run(`
    INSERT INTO qc_logs (id, test_id, param_key, control_name, control_date, value, mean, sd, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, id, testId, paramKey, String(controlName).trim(), String(controlDate).slice(0, 10), val, m, s, req.user.name, now);

  const z = Number(((val - m) / s).toFixed(2));
  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'QC_LOG_ADDED',
    entityType: 'qc_log',
    entityId: id,
    newValue: { testId, paramKey, controlDate, value: val, mean: m, sd: s, zScore: z },
    ip: req.clientIp
  });

  res.status(201).json({ success: true, id, zScore: z, outOf2SD: Math.abs(z) > 2 });
});

module.exports = router;
