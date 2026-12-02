const express = require('express');
const { db, logAudit } = require('../db');
const { authenticateToken, requirePermission } = require('../middleware/auth');

const router = express.Router();

function isValidEgyptianPhone(phone) {
  if (!phone) return true; // الهاتف اختياري أو حسب الحجز، لكن إذا أُدخل يجب أن يكون صحيحاً
  const clean = String(phone).replace(/[\s\-()]/g, '');
  return /^(\+?20)?01[0125][0-9]{8}$/.test(clean) || /^[0-9]{8,15}$/.test(clean);
}

// POST /api/patients
router.post('/', authenticateToken, requirePermission('create_order', 'تسجيل مريض جديد'), (req, res) => {
  const { name, age, ageUnit = 'years', birthDate = null, gender, phone = '', isPregnant = false, doctor = '', doctorId = null, contractId = null } = req.body || {};
  const cleanName = String(name || '').trim();
  const cleanPhone = String(phone || '').trim();

  if (!cleanName) {
    return res.status(400).json({ error: 'يرجى إدخال اسم المريض.' });
  }
  if (!gender || !['male', 'female'].includes(gender)) {
    return res.status(400).json({ error: 'يرجى تحديد نوع المريض (ذكر / أنثى) لاختيار المدى المرجعي الصحيح.' });
  }
  if (cleanPhone && !isValidEgyptianPhone(cleanPhone)) {
    return res.status(400).json({ error: 'رقم الهاتف غير صالح. يرجى إدخال رقم صحيح (مثال: 01012345678).' });
  }

  const count = db.prepare('SELECT COUNT(*) AS c FROM patients').get().c;
  let nextNum = count + 1001;
  let id = `PAT-${nextNum}`;
  while (db.prepare('SELECT 1 FROM patients WHERE id = ?').get(id)) {
    nextNum++;
    id = `PAT-${nextNum}`;
  }

  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO patients (id, name, age, age_unit, birth_date, gender, phone, is_pregnant, doctor_id, doctor_name, contract_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, cleanName, Number(age) || 0, ageUnit, birthDate, gender, cleanPhone,
    gender === 'female' && isPregnant ? 1 : 0, doctorId, String(doctor || 'طلب مريض مباشر').trim(),
    contractId || null, now
  );

  const created = db.prepare('SELECT * FROM patients WHERE id = ?').get(id);
  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'PATIENT_CREATED',
    entityType: 'patient',
    entityId: id,
    newValue: { name: cleanName, age, gender, phone: cleanPhone },
    ip: req.clientIp
  });

  res.status(201).json({
    patient: {
      id: created.id,
      name: created.name,
      age: created.age,
      ageUnit: created.age_unit,
      birthDate: created.birth_date,
      gender: created.gender,
      phone: created.phone,
      isPregnant: created.is_pregnant === 1,
      doctorId: created.doctor_id,
      doctor: created.doctor_name,
      contractId: created.contract_id,
      createdAt: created.created_at
    }
  });
});

// PUT /api/patients/:id
router.put('/:id', authenticateToken, requirePermission('edit_patient', 'تعديل بيانات مريض'), (req, res) => {
  const existing = db.prepare('SELECT * FROM patients WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'المريض غير موجود.' });

  const { name, age, ageUnit, birthDate, gender, phone, isPregnant, doctor, doctorId, contractId } = req.body || {};
  const cleanPhone = phone !== undefined ? String(phone).trim() : existing.phone;
  if (cleanPhone && !isValidEgyptianPhone(cleanPhone)) {
    return res.status(400).json({ error: 'رقم الهاتف غير صالح.' });
  }
  const nextGender = gender !== undefined ? gender : existing.gender;
  if (!['male', 'female'].includes(nextGender)) {
    return res.status(400).json({ error: 'نوع المريض غير صالح.' });
  }

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE patients SET
      name = ?, age = ?, age_unit = ?, birth_date = ?, gender = ?, phone = ?,
      is_pregnant = ?, doctor_id = ?, doctor_name = ?, contract_id = ?, updated_at = ?
    WHERE id = ?
  `).run(
    name !== undefined ? String(name).trim() : existing.name,
    age !== undefined ? (Number(age) || 0) : existing.age,
    ageUnit !== undefined ? ageUnit : existing.age_unit,
    birthDate !== undefined ? birthDate : existing.birth_date,
    nextGender,
    cleanPhone,
    nextGender === 'female' ? (isPregnant !== undefined ? (isPregnant ? 1 : 0) : existing.is_pregnant) : 0,
    doctorId !== undefined ? doctorId : existing.doctor_id,
    doctor !== undefined ? String(doctor).trim() : existing.doctor_name,
    contractId !== undefined ? contractId : existing.contract_id,
    now,
    existing.id
  );

  const updated = db.prepare('SELECT * FROM patients WHERE id = ?').get(existing.id);
  logAudit({
    userId: req.user.id,
    userName: req.user.name,
    actionType: 'PATIENT_UPDATED',
    entityType: 'patient',
    entityId: existing.id,
    oldValue: { name: existing.name, age: existing.age, gender: existing.gender, phone: existing.phone },
    newValue: { name: updated.name, age: updated.age, gender: updated.gender, phone: updated.phone },
    ip: req.clientIp
  });

  res.json({
    patient: {
      id: updated.id,
      name: updated.name,
      age: updated.age,
      ageUnit: updated.age_unit,
      birthDate: updated.birth_date,
      gender: updated.gender,
      phone: updated.phone,
      isPregnant: updated.is_pregnant === 1,
      doctorId: updated.doctor_id,
      doctor: updated.doctor_name,
      contractId: updated.contract_id,
      createdAt: updated.created_at
    }
  });
});

// GET /api/patients/:id/history - سجل النتائج السابقة لمريض معين
router.get('/:id/history', authenticateToken, requirePermission('view_patients', 'عرض ملف المريض'), (req, res) => {
  const patient = db.prepare('SELECT * FROM patients WHERE id = ?').get(req.params.id);
  if (!patient) return res.status(404).json({ error: 'المريض غير موجود.' });

  const rows = db.prepare(`
    SELECT r.order_id, r.test_id, r.param_key, r.value, o.created_at, o.status
    FROM order_results r
    JOIN orders o ON o.id = r.order_id
    WHERE o.patient_id = ? AND o.status != 'cancelled' AND r.is_not_performed = 0 AND r.value != ''
    ORDER BY o.created_at ASC
  `).all(patient.id);

  res.json({ history: rows });
});

module.exports = router;
