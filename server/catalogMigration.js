// ترحيل لمرة واحدة: تحديث أسماء وأسعار 50 تحليل حسب قائمة المستخدم (3 ديسمبر) وحذف الباقات الافتراضية الست.
// محمي بعلامة في schema_meta فلا يعمل إلا مرة واحدة ولا يلمس أي بيانات أخرى.
const { db } = require('./db');

const KEY = 'migration_catalog_2026_12_03';
const TESTS = [["CBC", "صورة الدم", 200.0], ["RBG", "سكر عشوائي", 50.0], ["HbA1c", "سكر تراكمي", 200.0], ["URINE", "البول", 50.0], ["STOOL", "البراز", 50.0], ["H.PYLORI-AG", "جرثومة", 200.0], ["BIL-T", "صفراء", 120.0], ["PREG-QUAL", "حمل عادي", 80.0], ["BHCG", "حمل رقمي", 200.0], ["URIC", "أملاح في الدم", 80.0], ["CREAT", "وظائف كلى", 80.0], ["UREA", "وظائف كلى", 80.0], ["AST", "وظائف كبد", 80.0], ["ALT", "وظائف كبد", 80.0], ["ALB", "وظائف كبد / ألبومين", 80.0], ["TP", "بروتين", 80.0], ["LIPID", "دهون / كوليسترول", 280.0], ["TSH", "هرمونات", 200.0], ["FSH", "هرمونات", 200.0], ["LH", "هرمونات", 200.0], ["T3", "هرمونات", 200.0], ["T4", "هرمونات", 200.0], ["FT3", "هرمونات", 200.0], ["FT4", "هرمونات", 200.0], ["UCULT", "مزرعة بول", 200.0], ["CRP", "البروتين التفاعلي", 80.0], ["ASOT", "التهاب اللوز", 80.0], ["RF", "روماتويد", 80.0], ["ESR", "سرعة ترسيب", 60.0], ["PT", "سيولة دم", 80.0], ["PTT", "سيولة دم", 80.0], ["CT", "معدل التجلط", 50.0], ["BT", "معدل النزيف", 50.0], ["HCV", "فيروس C", 120.0], ["HBsAg", "فيروس B", 120.0], ["HIV", "إيدز", 120.0], ["PCR-HCV", "البي سي آر فيروس C", 400.0], ["PCR-HBV", "البي سي آر فيروس B", 400.0], ["VIT-D", "فيتامين د", 400.0], ["ABO", "فصيلة دم", 50.0], ["FERRITIN", "مخزون حديد", 250.0], ["DRUGS-PANEL", "تحليل مخدرات", 300.0], ["SAA", "تحليل بروتين أميلويد", 300.0], ["WIDAL", "حمى التيفود (فيدال)", 200.0], ["HB", "تحليل أنيميا أو هيموجلوبين", 100.0], ["PROLACTIN", "هرمون اللبن", 200.0], ["AMH", "هرمون مخزون المبيض", 500.0], ["SEMEN", "سائل منوي", 200.0], ["G6PD", "أنيميا الفول", 300.0], ["CALCIUM", "كالسيوم توتال", 150.0]];
const PACKAGE_IDS = ['pkg-anemia-fatigue','pkg-full-executive','pkg-pre-marital','pkg-diabetes-comprehensive','pkg-pre-operative','pkg-liver-kidney-panel'];

async function applyCatalogMigration() {
  const done = await db.get('SELECT value FROM schema_meta WHERE key = ?', KEY);
  if (done) return;
  const tCount = (await db.get('SELECT COUNT(*) AS c FROM test_catalog'))?.c || 0;
  if (!tCount) return; // قاعدة فاضية: انتظر الـ seed
  let updated = 0, missing = [];
  await db.transaction(async (tx) => {
    for (const [code, nameAr, price] of TESTS) {
      const row = await tx.get('SELECT id FROM test_catalog WHERE UPPER(code) = ?', code.toUpperCase());
      if (!row) { missing.push(code); continue; }
      await tx.run('UPDATE test_catalog SET name_ar = ?, price = ?, is_active = 1 WHERE id = ?', nameAr, price, row.id);
      updated++;
    }
    for (const id of PACKAGE_IDS) await tx.run('DELETE FROM packages WHERE id = ?', id);
    await tx.run('INSERT OR REPLACE INTO schema_meta (key, value) VALUES (?, ?)', KEY, new Date().toISOString());
  });
  console.log('[migration] catalog: updated ' + updated + ' tests, removed default packages' + (missing.length ? ', missing: ' + missing.join(',') : ''));
}

module.exports = { applyCatalogMigration };
