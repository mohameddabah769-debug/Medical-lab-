const express = require('express');
const { db } = require('../db');
const { authenticateToken, requirePermission } = require('../middleware/auth');

const router = express.Router();

// GET /api/audit - للمدير فقط (غير قابل للتعديل أو الحذف نهائياً)
router.get('/', authenticateToken, requirePermission('view_audit', 'عرض سجل التدقيق'), (req, res) => {
  const { userId, actionType, dateFrom, dateTo, limit = 200 } = req.query || {};
  const conditions = [];
  const params = [];

  if (userId && userId !== 'all') {
    conditions.push('user_id = ?');
    params.push(userId);
  }
  if (actionType && actionType !== 'all') {
    conditions.push('action_type = ?');
    params.push(actionType);
  }
  if (dateFrom) {
    conditions.push('substr(created_at, 1, 10) >= ?');
    params.push(dateFrom);
  }
  if (dateTo) {
    conditions.push('substr(created_at, 1, 10) <= ?');
    params.push(dateTo);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const maxRows = Math.min(1000, Math.max(10, Number(limit) || 200));

  const logs = db.prepare(`SELECT * FROM audit_log ${whereClause} ORDER BY id DESC LIMIT ?`).all(...params, maxRows);
  const users = db.prepare('SELECT id, name FROM users ORDER BY name').all();
  const actionTypes = db.prepare('SELECT DISTINCT action_type FROM audit_log ORDER BY action_type').all().map(r => r.action_type);

  res.json({ logs, users, actionTypes });
});

module.exports = router;
