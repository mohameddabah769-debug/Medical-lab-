const express = require('express');
const { db, logAudit } = require('../db');
const { authenticateToken, requirePermission } = require('../middleware/auth');

const router = express.Router();

// GET /api/reagents
router.get('/', authenticateToken, requirePermission('view_reagents', 'عرض مخزون المستلزمات'), (req, res) => {
  const rows = db.prepare('SELECT * FROM reagents ORDER BY name ASC').all();
  res.json({ reagents: rows });
});

// POST /api/reagents
router.post('/', authenticateToken, requirePermission('manage_reagents', 'إضافة مستلزم مخبري'), (req, res) => {
  const { name, unit = 'test', quantity = 0, reorderLevel = 10, expiryDate = null, supplier = '', linkedTestId = null, consumePerTest = 1 } = req.body || {};
  if (!name || String(name).trim().length < 2) {
    return res.status(400).json({ error: 'يرجى إدخال اسم الكاشف / المستلزم.' });
  }
  const qty = Number(quantity);
  const reorder = Number(reorderLevel);
  const consume = Number(consumePerTest);
  if (isNaN(qty) || qty < 0 || isNaN(reorder) || reorder < 0 || isNaN(consume) || consume <= 0) {
    return res.status(400).json({ error: 'الكمية وحد إعادة الطلب ومعدل الاستهلاك يجب أن تكون أرقاماً موجبة صحيحة.' });
  }

  const id = `REG-${Date.now()}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO reagents (id, name, unit, quantity, reorder_level, expiry_date, supplier, linked_test_id, consume_per_test, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, String(name).trim(), String(unit).trim() || 'test', qty, reorder, expiryDate || null, String(supplier).trim(), linkedTestId || null, consume, now);

  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'REAGENT_CREATED',
    entityType: 'reagent',
    entityId: id,
    newValue: { name, quantity: qty, reorderLevel: reorder, linkedTestId },
    ip: req.clientIp
  });

  res.status(201).json({ success: true, reagent: db.prepare('SELECT * FROM reagents WHERE id = ?').get(id) });
});

// PUT /api/reagents/:id
router.put('/:id', authenticateToken, requirePermission('manage_reagents', 'تعديل مستلزم مخبري'), (req, res) => {
  const old = db.prepare('SELECT * FROM reagents WHERE id = ?').get(req.params.id);
  if (!old) return res.status(404).json({ error: 'المستلزم غير موجود.' });

  const { name, unit, quantity, reorderLevel, expiryDate, supplier, linkedTestId, consumePerTest } = req.body || {};
  const qty = quantity !== undefined ? Number(quantity) : old.quantity;
  const reorder = reorderLevel !== undefined ? Number(reorderLevel) : old.reorder_level;
  const consume = consumePerTest !== undefined ? Number(consumePerTest) : old.consume_per_test;

  if (isNaN(qty) || qty < 0 || isNaN(reorder) || reorder < 0 || isNaN(consume) || consume <= 0) {
    return res.status(400).json({ error: 'القيم الرقمية للمستلزم غير صالحة.' });
  }

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE reagents SET name = ?, unit = ?, quantity = ?, reorder_level = ?, expiry_date = ?, supplier = ?, linked_test_id = ?, consume_per_test = ?, updated_at = ?
    WHERE id = ?
  `).run(
    name ? String(name).trim() : old.name,
    unit ? String(unit).trim() : old.unit,
    qty, reorder,
    expiryDate !== undefined ? (expiryDate || null) : old.expiry_date,
    supplier !== undefined ? String(supplier).trim() : old.supplier,
    linkedTestId !== undefined ? (linkedTestId || null) : old.linked_test_id,
    consume, now, old.id
  );

  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'REAGENT_UPDATED',
    entityType: 'reagent',
    entityId: old.id,
    oldValue: { quantity: old.quantity, reorderLevel: old.reorder_level },
    newValue: { quantity: qty, reorderLevel: reorder },
    ip: req.clientIp
  });

  res.json({ success: true, reagent: db.prepare('SELECT * FROM reagents WHERE id = ?').get(old.id) });
});

// DELETE /api/reagents/:id
router.delete('/:id', authenticateToken, requirePermission('manage_reagents', 'حذف مستلزم مخبري'), (req, res) => {
  const old = db.prepare('SELECT * FROM reagents WHERE id = ?').get(req.params.id);
  if (!old) return res.status(404).json({ error: 'المستلزم غير موجود.' });
  db.prepare('DELETE FROM reagents WHERE id = ?').run(old.id);
  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'REAGENT_DELETED',
    entityType: 'reagent',
    entityId: old.id,
    oldValue: { name: old.name, quantity: old.quantity },
    ip: req.clientIp
  });
  res.json({ success: true });
});

module.exports = router;
