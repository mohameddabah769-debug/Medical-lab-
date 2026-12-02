const express = require('express');
const { db, logAudit } = require('../db');
const { authenticateToken, requirePermission } = require('../middleware/auth');
const LabTotals = require('../../shared/totals');
const { loadFullCatalog, hydrateOrder } = require('./data');

const router = express.Router();

// POST /api/finance/expenses
router.post('/expenses', authenticateToken, requirePermission('add_expense', 'إضافة مصروف تشغيلي'), (req, res) => {
  const { title, category = 'عام', amount, date, notes = '' } = req.body || {};
  const cleanTitle = String(title || category || '').trim();
  const numAmount = Number(amount);
  const expDate = String(date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const todayStr = new Date().toISOString().slice(0, 10);

  if (!cleanTitle) return res.status(400).json({ error: 'يرجى إدخال بيان المصروف.' });
  if (isNaN(numAmount) || numAmount <= 0) return res.status(400).json({ error: 'مبلغ المصروف يجب أن يكون أكبر من صفر.' });
  if (expDate > todayStr) return res.status(400).json({ error: 'لا يمكن تسجيل مصروف بتاريخ مستقبلي.' });

  const closedDay = db.prepare("SELECT id FROM day_closes WHERE close_date = ? AND status = 'closed'").get(expDate);
  if (closedDay) {
    return res.status(400).json({ error: `اليوم (${expDate}) مقفول محاسبياً ولا يمكن تسجيل مصروفات جديدة قبل إعادة فتحه من المدير.` });
  }

  const id = `EXP-${Date.now()}`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO expenses (id, title, category, amount, date, notes, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, cleanTitle, String(category).trim(), numAmount, expDate, String(notes).trim(), req.user.name, now);

  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'EXPENSE_ADDED',
    entityType: 'expense',
    entityId: id,
    newValue: { title: cleanTitle, category, amount: numAmount, date: expDate },
    ip: req.clientIp
  });

  res.status(201).json({ success: true, expense: db.prepare('SELECT * FROM expenses WHERE id = ?').get(id) });
});

// POST /api/finance/contracts
router.post('/contracts', authenticateToken, requirePermission('manage_contracts', 'إضافة جهة تعاقد'), (req, res) => {
  const { name, discountPercent = 0, patientSharePercent = 0 } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'يرجى إدخال اسم جهة التعاقد.' });

  const dPct = Number(discountPercent);
  const pPct = Number(patientSharePercent);
  if (isNaN(dPct) || dPct < 0 || dPct > 100) return res.status(400).json({ error: 'نسبة الخصم يجب أن تكون بين 0 و 100.' });
  if (isNaN(pPct) || pPct < 0 || pPct > 100) return res.status(400).json({ error: 'نسبة تحمل المريض يجب أن تكون بين 0 و 100.' });

  const id = `cont-${Date.now()}`;
  db.prepare('INSERT INTO contracts (id, name, discount_percent, patient_share_percent, active) VALUES (?, ?, ?, ?, 1)').run(
    id, String(name).trim(), dPct, pPct
  );

  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'CONTRACT_CREATED',
    entityType: 'contract',
    entityId: id,
    newValue: { name: String(name).trim(), discountPercent: dPct, patientSharePercent: pPct },
    ip: req.clientIp
  });

  res.status(201).json({ success: true, id });
});

// PUT /api/finance/contracts/:id - تعديل جهة تعاقد
router.put('/contracts/:id', authenticateToken, requirePermission('manage_contracts', 'تعديل جهة تعاقد'), (req, res) => {
  const existing = db.prepare('SELECT * FROM contracts WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'جهة التعاقد غير موجودة.' });

  const { name, discountPercent, patientSharePercent, active } = req.body || {};
  const dPct = discountPercent !== undefined ? Number(discountPercent) : existing.discount_percent;
  const pPct = patientSharePercent !== undefined ? Number(patientSharePercent) : existing.patient_share_percent;
  if (isNaN(dPct) || dPct < 0 || dPct > 100) return res.status(400).json({ error: 'نسبة الخصم يجب أن تكون بين 0 و 100.' });
  if (isNaN(pPct) || pPct < 0 || pPct > 100) return res.status(400).json({ error: 'نسبة تحمل المريض يجب أن تكون بين 0 و 100.' });

  db.prepare('UPDATE contracts SET name = ?, discount_percent = ?, patient_share_percent = ?, active = ? WHERE id = ?').run(
    name !== undefined ? String(name).trim() : existing.name,
    dPct, pPct, active !== undefined ? (active ? 1 : 0) : existing.active, existing.id
  );

  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'CONTRACT_UPDATED',
    entityType: 'contract',
    entityId: existing.id,
    oldValue: existing,
    newValue: { name: name ?? existing.name, discountPercent: dPct, patientSharePercent: pPct, active: active ?? existing.active },
    ip: req.clientIp
  });

  res.json({ success: true });
});

// DELETE /api/finance/contracts/:id - حذف أو أرشفة جهة تعاقد
router.delete('/contracts/:id', authenticateToken, requirePermission('manage_contracts', 'حذف أو أرشفة جهة تعاقد'), (req, res) => {
  const existing = db.prepare('SELECT * FROM contracts WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'جهة التعاقد غير موجودة.' });

  const used = db.prepare('SELECT 1 FROM patients WHERE contract_id = ? LIMIT 1').get(existing.id);
  if (used) {
    db.prepare('UPDATE contracts SET active = 0 WHERE id = ?').run(existing.id);
    logAudit({
      userId: req.user.id,
      userName: req.user.name,
      actionType: 'CONTRACT_ARCHIVED',
      entityType: 'contract',
      entityId: existing.id,
      oldValue: { active: existing.active },
      newValue: { active: 0 },
      reason: 'مرتبطة بسجلات مرضى سابقة - تم الأرشفة بدلاً من الحذف',
      ip: req.clientIp
    });
    return res.json({ success: true, archived: true, message: 'الجهة مرتبطة بسجلات مرضى سابقة؛ تم أرشفتها وإخفاؤها بدلاً من الحذف.' });
  }

  db.prepare('DELETE FROM contracts WHERE id = ?').run(existing.id);
  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'CONTRACT_DELETED',
    entityType: 'contract',
    entityId: existing.id,
    oldValue: existing,
    ip: req.clientIp
  });
  res.json({ success: true, archived: false, message: 'تم حذف جهة التعاقد بنجاح.' });
});

// ==========================================
// الأطباء المحيلون وعمولاتهم (Referring Doctors)
// ==========================================
router.get('/doctors', authenticateToken, (req, res) => {
  res.json({ doctors: db.prepare('SELECT * FROM doctors ORDER BY name ASC').all() });
});

router.post('/doctors', authenticateToken, requirePermission('manage_contracts', 'إضافة طبيب محيل'), (req, res) => {
  const { name, specialty = '', phone = '', commissionPercent = 0 } = req.body || {};
  if (!name || String(name).trim().length < 2) return res.status(400).json({ error: 'يرجى إدخال اسم الطبيب.' });
  const pct = Number(commissionPercent);
  if (isNaN(pct) || pct < 0 || pct > 100) return res.status(400).json({ error: 'نسبة العمولة يجب أن تكون بين 0 و 100.' });

  const id = `doc-${Date.now()}`;
  db.prepare('INSERT INTO doctors (id, name, specialty, phone, commission_percent, active) VALUES (?, ?, ?, ?, ?, 1)')
    .run(id, String(name).trim(), String(specialty).trim(), String(phone).trim(), pct);

  logAudit({ userId: req.user.id, userName: req.user.name, actionType: 'DOCTOR_CREATED', entityType: 'doctor', entityId: id, newValue: { name, commissionPercent: pct }, ip: req.clientIp });
  res.status(201).json({ success: true, doctor: db.prepare('SELECT * FROM doctors WHERE id = ?').get(id) });
});

router.delete('/doctors/:id', authenticateToken, requirePermission('manage_contracts', 'حذف طبيب محيل'), (req, res) => {
  const doc = db.prepare('SELECT * FROM doctors WHERE id = ?').get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'الطبيب غير موجود.' });
  db.prepare('DELETE FROM doctors WHERE id = ?').run(doc.id);
  logAudit({ userId: req.user.id, userName: req.user.name, actionType: 'DOCTOR_DELETED', entityType: 'doctor', entityId: doc.id, oldValue: doc, ip: req.clientIp });
  res.json({ success: true });
});

// ==========================================
// التقرير الشهري وعمولات الأطباء
// ==========================================
router.get('/monthly-report', authenticateToken, requirePermission('view_finance', 'عرض التقرير المالي الشهري'), (req, res) => {
  const month = String(req.query.month || new Date().toISOString().slice(0, 7)).slice(0, 7);
  const payRows = db.prepare('SELECT * FROM payments WHERE substr(created_at, 1, 7) = ?').all(month);
  const expRows = db.prepare('SELECT * FROM expenses WHERE substr(date, 1, 7) = ?').all(month);

  const totalCollections = LabTotals.round2(payRows.filter(p => p.type === 'payment').reduce((s, p) => s + Number(p.amount || 0), 0));
  const totalRefunds = LabTotals.round2(payRows.filter(p => p.type === 'refund').reduce((s, p) => s + Number(p.amount || 0), 0));
  const netRevenue = LabTotals.round2(totalCollections - totalRefunds);
  const totalExpenses = LabTotals.round2(expRows.reduce((s, e) => s + Number(e.amount || 0), 0));
  const netProfit = LabTotals.round2(netRevenue - totalExpenses);

  const catMap = {};
  for (const e of expRows) {
    const c = e.category || 'عام';
    catMap[c] = LabTotals.round2((catMap[c] || 0) + Number(e.amount || 0));
  }
  const expensesByCategory = Object.entries(catMap).map(([category, total]) => ({ category, total }));

  // عمولات الأطباء المحيلين
  const doctors = db.prepare('SELECT * FROM doctors').all();
  const { tests, packages } = loadFullCatalog();
  const monthOrders = db.prepare("SELECT * FROM orders WHERE substr(created_at, 1, 7) = ? AND status != 'cancelled' AND referred_by_doctor_id IS NOT NULL").all(month)
    .map(o => hydrateOrder(o, tests, packages));

  const doctorCommissions = doctors.map(d => {
    const dOrders = monthOrders.filter(o => o.referredByDoctorId === d.id);
    const totalNet = LabTotals.round2(dOrders.reduce((s, o) => s + Number(o.netAmount || 0), 0));
    const commissionDue = LabTotals.round2((totalNet * Number(d.commission_percent || 0)) / 100);
    return {
      id: d.id,
      name: d.name,
      specialty: d.specialty,
      commissionPercent: d.commission_percent,
      ordersCount: dOrders.length,
      totalNet,
      commissionDue
    };
  });

  res.json({
    month,
    totalCollections,
    totalRefunds,
    netRevenue,
    totalExpenses,
    netProfit,
    expensesByCategory,
    doctorCommissions
  });
});

// ==========================================
// إقفال اليومية / الوردية (Shift / Day Close)
// ==========================================
router.post('/day-close', authenticateToken, requirePermission('manage_day_close', 'إقفال اليومية والوردية'), (req, res) => {
  const closeDate = String((req.body && req.body.closeDate) || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const shiftName = String((req.body && req.body.shiftName) || 'اليوم الكامل').trim();
  const countedCash = LabTotals.round2(req.body && req.body.countedCash);

  if (isNaN(countedCash) || countedCash < 0) {
    return res.status(400).json({ error: 'يرجى إدخال النقدية الفعلية بالدرج بشكل صحيح.' });
  }

  const existingClosed = db.prepare("SELECT id FROM day_closes WHERE close_date = ? AND status = 'closed'").get(closeDate);
  if (existingClosed) {
    return res.status(400).json({ error: `تم إقفال يوم ${closeDate} مسبقاً. يمكن للمدير فقط إعادة فتحه.` });
  }

  const payRows = db.prepare('SELECT * FROM payments WHERE substr(created_at, 1, 10) = ?').all(closeDate);
  const expRows = db.prepare('SELECT * FROM expenses WHERE date = ?').all(closeDate);

  const totalCollections = LabTotals.round2(payRows.filter(p => p.type === 'payment').reduce((s, p) => s + Number(p.amount || 0), 0));
  const totalRefunds = LabTotals.round2(payRows.filter(p => p.type === 'refund').reduce((s, p) => s + Number(p.amount || 0), 0));
  const totalExpenses = LabTotals.round2(expRows.reduce((s, e) => s + Number(e.amount || 0), 0));
  const expectedCash = LabTotals.round2(totalCollections - totalRefunds - totalExpenses);
  const difference = LabTotals.round2(countedCash - expectedCash);

  const id = `CLOSE-${Date.now()}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO day_closes (id, close_date, shift_name, total_collections, total_expenses, total_refunds, expected_cash, counted_cash, difference, status, closed_by, closed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'closed', ?, ?)
  `).run(id, closeDate, shiftName, totalCollections, totalExpenses, totalRefunds, expectedCash, countedCash, difference, req.user.name, now);

  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'DAY_CLOSED',
    entityType: 'day_close',
    entityId: id,
    newValue: { closeDate, expectedCash, countedCash, difference },
    ip: req.clientIp
  });

  res.status(201).json({ success: true, dayClose: db.prepare('SELECT * FROM day_closes WHERE id = ?').get(id) });
});

router.post('/day-close/:id/reopen', authenticateToken, (req, res) => {
  if (req.user.role_id !== 'director') {
    logAudit({ userId: req.user.id, userName: req.user.name, actionType: 'FORBIDDEN_ACTION', entityType: 'day_close', entityId: req.params.id, reason: 'إعادة فتح يومية مقفلة - للمدير فقط', ip: req.clientIp });
    return res.status(403).json({ error: 'إعادة فتح اليومية المقفلة مسموح لمدير المختبر فقط.' });
  }
  const { reason } = req.body || {};
  if (!reason || String(reason).trim().length < 3) {
    return res.status(400).json({ error: 'يرجى كتابة سبب إعادة فتح اليومية.' });
  }
  const row = db.prepare('SELECT * FROM day_closes WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'سجل الإقفال غير موجود.' });

  const now = new Date().toISOString();
  db.prepare("UPDATE day_closes SET status = 'reopened', reopened_by = ?, reopened_at = ? WHERE id = ?").run(req.user.name, now, row.id);

  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'DAY_CLOSE_REOPENED',
    entityType: 'day_close',
    entityId: row.id,
    oldValue: { status: row.status },
    newValue: { status: 'reopened' },
    reason: String(reason).trim(),
    ip: req.clientIp
  });

  res.json({ success: true });
});

module.exports = router;
