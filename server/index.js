const path = require('path');
const express = require('express');
const { ready } = require('./db');
const { applyCatalogMigration } = require('./catalogMigration');
const { seedDatabaseIfEmpty, flagUsersWithDefaultPasswords, applyAdminPasswordReset } = require('./seed');
const { scheduleDailyBackup } = require('./backup');

const authRoutes = require('./routes/auth');
const backupRoutes = require('./routes/backup');
const { router: dataRoutes } = require('./routes/data');
const auditRoutes = require('./routes/audit');
const patientRoutes = require('./routes/patients');
const orderRoutes = require('./routes/orders');
const catalogRoutes = require('./routes/catalog');
const financeRoutes = require('./routes/finance');
const staffRoutes = require('./routes/staff');
const sampleRoutes = require('./routes/samples');
const reagentsRoutes = require('./routes/reagents');
const qcRoutes = require('./routes/qc');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true }));

// تهيئة قاعدة البيانات والبيانات الأولية وتشغيل النسخ الاحتياطي اليومي
const bootPromise = (async () => {
  await ready;
  await seedDatabaseIfEmpty();
  await flagUsersWithDefaultPasswords();
  await applyAdminPasswordReset();
  await applyCatalogMigration();
  scheduleDailyBackup();
})();

// نقاط النهاية للخادم (API)
app.use('/api/auth', authRoutes);
app.use('/api/backup', backupRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/patients', patientRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/samples', sampleRoutes);
app.use('/api/reagents', reagentsRoutes);
app.use('/api/qc', qcRoutes);
app.use('/api', dataRoutes);

// مشاركة ملفات الحسابات والمدى المرجعي الموحدة مع الواجهة بدون تكرار
app.use('/shared', express.static(path.join(__dirname, '..', 'shared')));

// خدمة ملفات الواجهة الأمامية المجمعة محلياً
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/health', (req, res) => {
  res.json({ ok: true, time: new Date().toISOString(), version: '2.0.0' });
});

// SPA fallback
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'المسار غير موجود.' });
  }
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

bootPromise.then(() => {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`========================================================`);
    console.log(`  LabCore Pro LIS Server running on http://localhost:${PORT}`);
    console.log(`========================================================`);
  });
}).catch((err) => {
  console.error('Failed to initialize database:', err);
  process.exit(1);
});
