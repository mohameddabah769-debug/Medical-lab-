const { db, getSetting, logAudit } = require('../db');

function getClientIp(req) {
  return (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').toString().split(',')[0].trim();
}

function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'] || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const token = bearerToken || (req.query && req.query.token ? String(req.query.token) : null);

  if (!token) {
    return res.status(401).json({ error: 'يجب تسجيل الدخول أولاً للوصول إلى النظام.' });
  }

  const session = db.prepare('SELECT * FROM sessions WHERE token = ?').get(token);
  if (!session) {
    return res.status(401).json({ error: 'جلسة العمل غير صالحة أو منتهية، يرجى تسجيل الدخول.' });
  }

  const now = Date.now();
  const expiresAt = new Date(session.expires_at).getTime();
  if (now > expiresAt) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى تسجيل الدخول مجدداً.' });
  }

  const inactivityMins = Number(getSetting('inactivityTimeoutMinutes', 30)) || 30;
  const lastAct = new Date(session.last_activity_at).getTime();
  if (inactivityMins > 0 && (now - lastAct) > inactivityMins * 60 * 1000) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return res.status(401).json({ error: `تم تسجيل الخروج تلقائياً لعدم النشاط لأكثر من ${inactivityMins} دقيقة.` });
  }

  const user = db.prepare('SELECT id, name, username, role_id, phone, email, status, custom_permissions, joined_date FROM users WHERE id = ?').get(session.user_id);
  if (!user || user.status !== 'active') {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return res.status(401).json({ error: 'الحساب غير موجود أو تم تعطيله من قبل الإدارة.' });
  }

  const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(user.role_id);
  let permissions = [];
  if (user.custom_permissions) {
    try { permissions = JSON.parse(user.custom_permissions); } catch { permissions = []; }
  } else if (role && role.permissions) {
    try { permissions = JSON.parse(role.permissions); } catch { permissions = []; }
  }

  // تحديث وقت آخر نشاط
  db.prepare('UPDATE sessions SET last_activity_at = ? WHERE token = ?').run(new Date(now).toISOString(), token);

  req.sessionToken = token;
  req.user = user;
  req.role = role ? { id: role.id, title: role.title, color: role.color } : { id: user.role_id, title: user.role_id };
  req.permissions = permissions;
  req.clientIp = getClientIp(req);
  next();
}

function requirePermission(actionKey, arabicActionName = '') {
  return (req, res, next) => {
    if (!req.permissions || !req.permissions.includes(actionKey)) {
      logAudit({
        userId: req.user?.id || null,
        userName: req.user?.name || 'غير معروف',
        actionType: 'FORBIDDEN_ACTION',
        entityType: 'permission',
        entityId: actionKey,
        newValue: { path: req.originalUrl, method: req.method },
        reason: arabicActionName || actionKey,
        ip: req.clientIp || ''
      });
      return res.status(403).json({
        error: `غير مصرح لك بتنفيذ هذه العملية (${arabicActionName || actionKey}). تواصل مع مدير المختبر.`
      });
    }
    next();
  };
}

module.exports = {
  getClientIp,
  authenticateToken,
  requirePermission
};
