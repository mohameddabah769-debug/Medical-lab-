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

function advanceSample(sample, user, ip) {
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

  db.prepare(`
    UPDATE samples SET status = ?, collected_by = ?, collected_at = ?, received_by = ?, received_at = ?, updated_at = ?
    WHERE id = ?
  `).run(nextStatus, collectedBy, collectedAt, receivedBy, receivedAt, now, sample.id);

  logAudit({
    userId: user.id,
    userName: user.name,
    actionType: 'SAMPLE_STATUS_CHANGED',
    entityType: 'sample',
    entityId: sample.id,
    oldValue: { status: sample.status },
    newValue: { status: nextStatus, barcode: sample.barcode },
    ip
  });

  return { sample: db.prepare('SELECT * FROM samples WHERE id = ?').get(sample.id) };
}

// POST /api/samples/scan - مسح أو إدخال باركود العينة لنقلها للمرحلة التالية
router.post('/scan', authenticateToken, requirePermission('manage_samples', 'تتبع العينات بالباركود'), (req, res) => {
  const { barcode } = req.body || {};
  const clean = String(barcode || '').trim();
  if (!clean) return res.status(400).json({ error: 'يرجى إدخال أو مسح باركود العينة.' });

  const sample = db.prepare('SELECT * FROM samples WHERE barcode = ? OR id = ?').get(clean, clean);
  if (!sample) return res.status(404).json({ error: `لم يتم العثور على عينة بالباركود "${clean}".` });

  const result = advanceSample(sample, req.user, req.clientIp);
  if (result.error) return res.status(400).json({ error: result.error });
  res.json({ success: true, sample: result.sample, label: SAMPLE_LABELS[result.sample.status] });
});

// POST /api/samples/:id/advance
router.post('/:id/advance', authenticateToken, requirePermission('manage_samples', 'نقل العينة للمرحلة التالية'), (req, res) => {
  const sample = db.prepare('SELECT * FROM samples WHERE id = ?').get(req.params.id);
  if (!sample) return res.status(404).json({ error: 'العينة غير موجودة.' });
  const result = advanceSample(sample, req.user, req.clientIp);
  if (result.error) return res.status(400).json({ error: result.error });
  res.json({ success: true, sample: result.sample, label: SAMPLE_LABELS[result.sample.status] });
});

// POST /api/samples/:id/reject
router.post('/:id/reject', authenticateToken, requirePermission('manage_samples', 'رفض عينة'), (req, res) => {
  const sample = db.prepare('SELECT * FROM samples WHERE id = ?').get(req.params.id);
  if (!sample) return res.status(404).json({ error: 'العينة غير موجودة.' });
  const { reason } = req.body || {};
  if (!reason || String(reason).trim().length < 3) {
    return res.status(400).json({ error: 'يرجى كتابة سبب رفض العينة.' });
  }
  const now = new Date().toISOString();
  db.prepare("UPDATE samples SET status = 'rejected', reject_reason = ?, updated_at = ? WHERE id = ?").run(String(reason).trim(), now, sample.id);

  logAudit({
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
  res.json({ success: true, sample: db.prepare('SELECT * FROM samples WHERE id = ?').get(sample.id) });
});

// POST /api/samples/:id/redraw
router.post('/:id/redraw', authenticateToken, requirePermission('manage_samples', 'طلب إعادة سحب عينة'), (req, res) => {
  const sample = db.prepare('SELECT * FROM samples WHERE id = ?').get(req.params.id);
  if (!sample) return res.status(404).json({ error: 'العينة غير موجودة.' });
  const now = new Date().toISOString();
  db.prepare("UPDATE samples SET status = 'redraw', updated_at = ? WHERE id = ?").run(now, sample.id);
  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'SAMPLE_REDRAW_REQUESTED',
    entityType: 'sample',
    entityId: sample.id,
    oldValue: { status: sample.status },
    newValue: { status: 'redraw' },
    ip: req.clientIp
  });
  res.json({ success: true, sample: db.prepare('SELECT * FROM samples WHERE id = ?').get(sample.id) });
});

module.exports = router;
