const express = require('express');
const { db, logAudit } = require('../db');
const { authenticateToken, requirePermission } = require('../middleware/auth');

const router = express.Router();

const SAMPLE_FLOW = ['awaiting_collection', 'collected', 'received', 'analyzing', 'analyzed', 'validated'];
const SAMPLE_LABELS = {
  awaiting_collection: 'بانتظار السحب',
  collected: 'تم السحب',
  received: 'تم الاستلام في المعمل',
  analyzing: 'قيد التحليل',
  analyzed: 'تم التحليل',
  validated: 'معتمد',
  rejected: 'مرفوضة',
  redraw: 'إعادة سحب'
};

async function advanceSample(sample, user, ip) {
  const idx = SAMPLE_FLOW.indexOf(sample.status);
  if (idx === -1 || idx >= SAMPLE_FLOW.length - 1) {
    return { error: `العينة في حالة "${SAMPLE_LABELS[sample.status] || sample.status}" ولا يمكن نقلها تلقائياً.` };
  }
  const nextStatus = SAMPLE_FLOW[idx + 1];
  const now = new Date().toISOString();

  let collectedBy = sample.collected_by;
  let collectedAt = sample.collected_at;
  let receivedBy = sample.received_by;
  let receivedAt = sample.received_at;

  if (nextStatus === 'collected') {
    collectedBy = user.name;
    collectedAt = now;
  } else if (nextStatus === 'received') {
    receivedBy = user.name;
    receivedAt = now;
  }

  await db.run(`
    UPDATE samples SET status = ?, collected_by = ?, collected_at = ?, received_by = ?, received_at = ?, updated_at = ?
    WHERE id = ?
  `, nextStatus, collectedBy, collectedAt, receivedBy, receivedAt, now, sample.id);

  await logAudit({
    userId: user.id,
    userName: user.name,
    actionType: 'SAMPLE_STATUS_CHANGED',
    entityType: 'sample',
    entityId: sample.id,
    oldValue: { status: sample.status },
    newValue: { status: nextStatus, barcode: sample.barcode },
    ip
  });

  return { sample: await db.get('SELECT * FROM samples WHERE id = ?', sample.id) };
}

// POST /api/samples/scan - مسح أو إدخال باركود العينة لنقلها للمرحلة التالية
router.post('/scan', authenticateToken, requirePermission('manage_samples', 'تتبع العينات بالباركود'), async (req, res) => {
  const { barcode } = req.body || {};
  const clean = String(barcode || '').trim();
  if (!clean) return res.status(400).json({ error: 'يرجى إدخال أو مسح باركود العينة.' });

  const sample = await db.get('SELECT * FROM samples WHERE barcode = ? OR id = ?', clean, clean);
  if (!sample) return res.status(404).json({ error: `لم يتم العثور على عينة بالباركود "${clean}".` });

  const result = await advanceSample(sample, req.user, req.clientIp);
  if (result.error) return res.status(400).json({ error: result.error });
  res.json({ success: true, sample: result.sample, label: SAMPLE_LABELS[result.sample.status] });
});

// POST /api/samples/:id/advance
router.post('/:id/advance', authenticateToken, requirePermission('manage_samples', 'نقل العينة للمرحلة التالية'), async (req, res) => {
  const sample = await db.get('SELECT * FROM samples WHERE id = ?', req.params.id);
  if (!sample) return res.status(404).json({ error: 'العينة غير موجودة.' });
  const result = await advanceSample(sample, req.user, req.clientIp);
  if (result.error) return res.status(400).json({ error: result.error });
  res.json({ success: true, sample: result.sample, label: SAMPLE_LABELS[result.sample.status] });
});

// POST /api/samples/:id/reject
router.post('/:id/reject', authenticateToken, requirePermission('manage_samples', 'رفض عينة'), async (req, res) => {
  const sample = await db.get('SELECT * FROM samples WHERE id = ?', req.params.id);
  if (!sample) return res.status(404).json({ error: 'العينة غير موجودة.' });
  const { reason } = req.body || {};
  if (!reason || String(reason).trim().length < 3) {
    return res.status(400).json({ error: 'يرجى كتابة سبب رفض العينة.' });
  }
  const now = new Date().toISOString();
  await db.run("UPDATE samples SET status = 'rejected', reject_reason = ?, updated_at = ? WHERE id = ?", String(reason).trim(), now, sample.id);

  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'SAMPLE_REJECTED',
    entityType: 'sample',
    entityId: sample.id,
    oldValue: { status: sample.status },
    newValue: { status: 'rejected' },
    reason: String(reason).trim(),
    ip: req.clientIp
  });
  res.json({ success: true, sample: await db.get('SELECT * FROM samples WHERE id = ?', sample.id) });
});

// POST /api/samples/:id/redraw
router.post('/:id/redraw', authenticateToken, requirePermission('manage_samples', 'طلب إعادة سحب عينة'), async (req, res) => {
  const sample = await db.get('SELECT * FROM samples WHERE id = ?', req.params.id);
  if (!sample) return res.status(404).json({ error: 'العينة غير موجودة.' });
  const now = new Date().toISOString();
  await db.run("UPDATE samples SET status = 'redraw', updated_at = ? WHERE id = ?", now, sample.id);
  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'SAMPLE_REDRAW_REQUESTED',
    entityType: 'sample',
    entityId: sample.id,
    oldValue: { status: sample.status },
    newValue: { status: 'redraw' },
    ip: req.clientIp
  });
  res.json({ success: true, sample: await db.get('SELECT * FROM samples WHERE id = ?', sample.id) });
});

module.exports = router;
