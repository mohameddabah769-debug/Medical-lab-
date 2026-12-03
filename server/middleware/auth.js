const { db, getSetting, logAudit } = require('../db');

function getClientIp(req) {
  return (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').toString().split(',')[0].trim();
}

async function authenticateToken(req, res, next) {
  try {
    const authHeader = req.headers['authorization'] || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const token = bearerToken || (req.query && req.query.token ? String(req.query.token) : null);

    if (!token) {
      return res.status(401).json({ error: 'يجب تسجيل الدخول أولاً للوصول إلى النظام.' });
    }

    const session = await db.get('SELECT * FROM sessions WHERE token = ?', token);
    if (!session) {
      return res.status(401).json({ error: 'جلسة العمل غير صالحة أو منتهية، يرجى تسجيل الدخول.' });
    }

    const now = Date.now();
    const expiresAt = new Date(session.expires_at).getTime();
    if (now > expiresAt) {
      await db.run('DELETE FROM sessions WHERE token = ?', token);
      return res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى تسجيل الدخول مجدداً.' });
    }

    const inactivityMins = Number(await getSetting('inactivityTimeoutMinutes', 30)) || 30;
    const lastAct = new Date(session.last_activity_at).getTime();
    if (inactivityMins > 0 && (now - lastAct) > inactivityMins * 60 * 1000) {
      await db.run('DELETE FROM sessions WHERE token = ?', token);
      return res.status(401).json({ error: `تم تسجيل الخروج تلقائياً لعدم النشاط لأكثر من ${inactivityMins} دقيقة.` });
    }

    const user = await db.get('SELECT id, name, username, role_id, phone, email, status, custom_permissions, must_change_password, joined_date FROM users WHERE id = ?', session.user_id);
    if (!user || user.status !== 'active') {
      await db.run('DELETE FROM sessions WHERE token = ?', token);
      return res.status(401).json({ error: 'الحساب غير موجود أو تم تعطيله من قبل الإدارة.' });
    }

    // إجبار تغيير كلمة السر عند أول دخول: لا يسمح بأي عملية أخرى قبل تغييرها
    if (user.must_change_password === 1) {
      const allowedWhileMustChange = ['/api/auth/me', '/api/auth/logout', '/api/auth/change-password'];
      const reqPath = (req.originalUrl || '').split('?')[0];
      if (!allowedWhileMustChange.includes(reqPath)) {
        return res.status(403).json({
          code: 'PASSWORD_CHANGE_REQUIRED',
          error: 'يجب تغيير كلمة السر المؤقتة قبل استخدام النظام.'
        });
      }
    }

    const role = await db.get('SELECT * FROM roles WHERE id = ?', user.role_id);
    let permissions = [];
    if (user.custom_permissions) {
      try { permissions = JSON.parse(user.custom_permissions); } catch { permissions = []; }
    } else if (role && role.permissions) {
      try { permissions = JSON.parse(role.permissions); } catch { permissions = []; }
    }

    await db.run('UPDATE sessions SET last_activity_at = ? WHERE token = ?', new Date(now).toISOString(), token);

    req.sessionToken = token;
    req.user = user;
    req.role = role ? { id: role.id, title: role.title, color: role.color } : { id: user.role_id, title: user.role_id };
    req.permissions = permissions;
    req.clientIp = getClientIp(req);
    next();
  } catch (err) {
    next(err);
  }
}

function requirePermission(actionKey, arabicActionName = '') {
  return async (req, res, next) => {
    if (!req.permissions || !req.permissions.includes(actionKey)) {
      await logAudit({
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
