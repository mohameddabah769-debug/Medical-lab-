const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { db, getSetting, logAudit } = require('../db');
const { authenticateToken, getClientIp } = require('../middleware/auth');

const router = express.Router();

// POST /api/auth/login
router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  const cleanUser = String(username || '').trim();
  const cleanPass = String(password || '');
  const ip = getClientIp(req);

  if (!cleanUser || !cleanPass) {
    return res.status(400).json({ error: 'يرجى إدخال اسم المستخدم وكلمة المرور.' });
  }

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(cleanUser);
  if (!user) {
    logAudit({
      userName: cleanUser,
      actionType: 'LOGIN_FAILED',
      entityType: 'auth',
      entityId: cleanUser,
      reason: 'اسم مستخدم غير موجود',
      ip
    });
    return res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' });
  }

  if (user.status !== 'active') {
    logAudit({
      userId: user.id,
      userName: user.name,
      actionType: 'LOGIN_FAILED_DISABLED',
      entityType: 'auth',
      entityId: user.id,
      reason: 'حساب معطل',
      ip
    });
    return res.status(403).json({ error: 'هذا الحساب معطل حالياً. يرجى مراجعة مدير المختبر.' });
  }

  // فحص القفل المؤقت بعد 5 محاولات خاطئة
  if (user.locked_until) {
    const lockTime = new Date(user.locked_until).getTime();
    if (Date.now() < lockTime) {
      const minsLeft = Math.ceil((lockTime - Date.now()) / 60000);
      logAudit({
        userId: user.id,
        userName: user.name,
        actionType: 'LOGIN_BLOCKED_LOCKED',
        entityType: 'auth',
        entityId: user.id,
        reason: `الحساب مقفل مؤقتاً (${minsLeft} دقيقة متبقية)`,
        ip
      });
      return res.status(429).json({
        error: `الحساب مقفل مؤقتاً بسبب محاولات دخول خاطئة متكررة. حاول مجدداً بعد ${minsLeft} دقيقة.`
      });
    }
  }

  const isMatch = bcrypt.compareSync(cleanPass, user.password_hash);
  if (!isMatch) {
    const nextAttempts = (Number(user.failed_attempts) || 0) + 1;
    if (nextAttempts >= 5) {
      const lockedUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(nextAttempts, lockedUntil, user.id);
      logAudit({
        userId: user.id,
        userName: user.name,
        actionType: 'ACCOUNT_LOCKED',
        entityType: 'auth',
        entityId: user.id,
        newValue: { failed_attempts: nextAttempts, locked_until: lockedUntil },
        reason: 'تم قفل الحساب 15 دقيقة بعد 5 محاولات دخول خاطئة',
        ip
      });
      return res.status(429).json({
        error: 'تم إدخال كلمة مرور خاطئة 5 مرات. تم قفل الحساب مؤقتاً لمدة 15 دقيقة.'
      });
    } else {
      db.prepare('UPDATE users SET failed_attempts = ? WHERE id = ?').run(nextAttempts, user.id);
      logAudit({
        userId: user.id,
        userName: user.name,
        actionType: 'LOGIN_FAILED',
        entityType: 'auth',
        entityId: user.id,
        newValue: { failed_attempts: nextAttempts },
        reason: 'كلمة مرور خاطئة',
        ip
      });
      return res.status(401).json({
        error: `كلمة المرور غير صحيحة (محاولة ${nextAttempts} من 5).`
      });
    }
  }

  // نجاح الدخول: تصفير العداد وإنشاء جلسة
  db.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?').run(user.id);

  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  db.prepare(`
    INSERT INTO sessions (token, user_id, created_at, last_activity_at, expires_at, ip, user_agent)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(token, user.id, now.toISOString(), now.toISOString(), expiresAt, ip, (req.headers['user-agent'] || '').slice(0, 200));

  const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(user.role_id);
  let permissions = [];
  if (user.custom_permissions) {
    try { permissions = JSON.parse(user.custom_permissions); } catch { permissions = []; }
  } else if (role && role.permissions) {
    try { permissions = JSON.parse(role.permissions); } catch { permissions = []; }
  }

  logAudit({
    userId: user.id,
    userName: user.name,
    actionType: 'LOGIN_SUCCESS',
    entityType: 'auth',
    entityId: user.id,
    ip
  });

  res.json({
    token,
    user: {
      id: user.id,
      name: user.name,
      username: user.username,
      role_id: user.role_id,
      phone: user.phone,
      email: user.email,
      status: user.status
    },
    role: role ? { id: role.id, title: role.title, color: role.color } : { id: user.role_id, title: user.role_id },
    permissions,
    inactivityTimeoutMinutes: Number(getSetting('inactivityTimeoutMinutes', 30)) || 30
  });
});

// POST /api/auth/logout
router.post('/logout', authenticateToken, (req, res) => {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(req.sessionToken);
  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'LOGOUT',
    entityType: 'auth',
    entityId: req.user.id,
    ip: req.clientIp
  });
  res.json({ success: true });
});

// GET /api/auth/me
router.get('/me', authenticateToken, (req, res) => {
  res.json({
    user: req.user,
    role: req.role,
    permissions: req.permissions,
    inactivityTimeoutMinutes: Number(getSetting('inactivityTimeoutMinutes', 30)) || 30
  });
});

// POST /api/auth/change-password
router.post('/change-password', authenticateToken, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'يرجى إدخال كلمة المرور الحالية والجديدة.' });
  }
  if (String(newPassword).length < 6) {
    return res.status(400).json({ error: 'يجب أن لا تقل كلمة المرور الجديدة عن 6 أحرف.' });
  }

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user || !bcrypt.compareSync(String(currentPassword), user.password_hash)) {
    return res.status(401).json({ error: 'كلمة المرور الحالية غير صحيحة.' });
  }

  const newHash = bcrypt.hashSync(String(newPassword), 10);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, user.id);

  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'PASSWORD_CHANGED',
    entityType: 'user',
    entityId: req.user.id,
    ip: req.clientIp
  });

  res.json({ success: true, message: 'تم تغيير كلمة المرور بنجاح.' });
});

module.exports = router;
