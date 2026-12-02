const express = require('express');
const bcrypt = require('bcryptjs');
const { db, logAudit } = require('../db');
const { authenticateToken, requirePermission } = require('../middleware/auth');

const router = express.Router();

// POST /api/staff - إضافة موظف جديد
router.post('/', authenticateToken, requirePermission('manage_staff', 'إضافة موظف جديد'), async (req, res) => {
  const { name, username, password, role = 'receptionist', phone = '', email = '' } = req.body || {};
  const cleanName = String(name || '').trim();
  const cleanUsername = String(username || '').trim();
  const cleanPass = String(password || '');

  if (!cleanName || !cleanUsername) {
    return res.status(400).json({ error: 'يرجى إدخال الاسم واسم المستخدم.' });
  }
  if (cleanPass.length < 6) {
    return res.status(400).json({ error: 'يجب أن لا تقل كلمة المرور عن 6 أحرف.' });
  }

  const dup = await db.get('SELECT id FROM users WHERE LOWER(username) = LOWER(?)', cleanUsername);
  if (dup) {
    return res.status(409).json({ error: `اسم المستخدم "${cleanUsername}" مستخدم بالفعل، يرجى اختيار اسم آخر.` });
  }

  const id = `STAFF-${Date.now().toString().slice(-5)}`;
  const hash = bcrypt.hashSync(cleanPass, 10);
  const now = new Date().toISOString();

  await db.run(`
    INSERT INTO users (id, name, username, password_hash, role_id, phone, email, status, joined_date, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `, id, cleanName, cleanUsername, hash, role, String(phone).trim(), String(email).trim(), now.slice(0, 10), now);

  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'USER_CREATED',
    entityType: 'user',
    entityId: id,
    newValue: { name: cleanName, username: cleanUsername, role },
    ip: req.clientIp
  });

  res.status(201).json({ success: true, id });
});

// PUT /api/staff/:id - تعديل بيانات موظف أو دوره أو حالته
router.put('/:id', authenticateToken, requirePermission('manage_staff', 'تعديل بيانات موظف'), async (req, res) => {
  const target = await db.get('SELECT * FROM users WHERE id = ?', req.params.id);
  if (!target) return res.status(404).json({ error: 'الموظف غير موجود.' });

  const { name, role, phone, email, status, customPermissions } = req.body || {};

  if (status === 'disabled') {
    if (target.id === req.user.id) {
      return res.status(400).json({ error: 'لا يمكنك تعطيل حسابك الشخصي أثناء تسجيل الدخول به.' });
    }
    if (target.role_id === 'director') {
      const activeDirectors = (await db.get("SELECT COUNT(*) AS c FROM users WHERE role_id = 'director' AND status = 'active'")).c;
      if (activeDirectors <= 1) {
        return res.status(400).json({ error: 'لا يمكن تعطيل آخر حساب مدير نشط في النظام لمنع فقدان السيطرة.' });
      }
    }
  }

  if (role && role !== 'director' && target.role_id === 'director' && target.status === 'active') {
    const activeDirectors = (await db.get("SELECT COUNT(*) AS c FROM users WHERE role_id = 'director' AND status = 'active'")).c;
    if (activeDirectors <= 1) {
      return res.status(400).json({ error: 'لا يمكن خفض صلاحية آخر مدير نشط في النظام.' });
    }
  }

  await db.run(`
    UPDATE users SET name = ?, role_id = ?, phone = ?, email = ?, status = ?, custom_permissions = ?
    WHERE id = ?
  `,
    name !== undefined ? String(name).trim() : target.name,
    role !== undefined ? role : target.role_id,
    phone !== undefined ? String(phone).trim() : target.phone,
    email !== undefined ? String(email).trim() : target.email,
    status !== undefined ? status : target.status,
    customPermissions !== undefined ? (customPermissions ? JSON.stringify(customPermissions) : null) : target.custom_permissions,
    target.id
  );

  if (status === 'disabled') {
    await db.run('DELETE FROM sessions WHERE user_id = ?', target.id);
  }

  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: status && status !== target.status ? (status === 'disabled' ? 'USER_DISABLED' : 'USER_ENABLED') : 'USER_UPDATED',
    entityType: 'user',
    entityId: target.id,
    oldValue: { name: target.name, role: target.role_id, status: target.status },
    newValue: { name: name ?? target.name, role: role ?? target.role_id, status: status ?? target.status },
    ip: req.clientIp
  });

  res.json({ success: true });
});

// POST /api/staff/:id/reset-password - إعادة تعيين كلمة مرور موظف من قبل المدير
router.post('/:id/reset-password', authenticateToken, requirePermission('manage_staff', 'إعادة تعيين كلمة مرور موظف'), async (req, res) => {
  const target = await db.get('SELECT * FROM users WHERE id = ?', req.params.id);
  if (!target) return res.status(404).json({ error: 'الموظف غير موجود.' });

  const { newPassword } = req.body || {};
  if (!newPassword || String(newPassword).length < 6) {
    return res.status(400).json({ error: 'يجب أن لا تقل كلمة المرور الجديدة عن 6 أحرف.' });
  }

  const hash = bcrypt.hashSync(String(newPassword), 10);
  await db.run('UPDATE users SET password_hash = ?, failed_attempts = 0, locked_until = NULL WHERE id = ?', hash, target.id);

  await logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'ADMIN_PASSWORD_RESET',
    entityType: 'user',
    entityId: target.id,
    newValue: { username: target.username },
    ip: req.clientIp
  });

  res.json({ success: true, message: `تم إعادة تعيين كلمة المرور للموظف ${target.name} بنجاح.` });
});

module.exports = router;
