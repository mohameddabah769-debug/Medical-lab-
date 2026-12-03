const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const reshaper = require('arabic-reshaper');
const bidiFactory = require('bidi-js');
const LabRanges = require('../shared/ranges');

const bidi = bidiFactory();

const FONT_PATH = path.join(__dirname, 'fonts', 'tahoma.ttf');
const LOGO_PATH = path.join(__dirname, '..', 'public', 'assets', 'serum-logo.jpg');

// كيفية عرض العربي بشكل صحيح في pdfkit:
// ١) pdfkit يقسم النص عند المسافات إلى مقاطع، وكل مقطع يمر على fontkit الذي يعكس
//    ترتيب الحروف داخل المقطع فقط (بدون إعادة ترتيب المقاطع)، فيظهر ترتيب الكلمات معكوساً.
// ٢) الحل: نشبّك الحروف بـ arabic-reshaper ثم نعيد ترتيب النص بالكامل بـ bidi-js
//    (الترتيب المرئي النهائي)، ونمنع fontkit من العكس مرة أخرى بفرض الاتجاه ltr
//    عبر forceLtrLayout بالأسفل. الحروف تُرسم كما هي بالترتيب المرئي الصحيح.
// ٣) مقاطع الأرقام/الحروف اللاتينية تُغلَّف بعلامات عزل (LRI/PDI) أثناء حساب الترتيب
//    حتى لا تنعكس الأرقام ذات الفواصل (مثل الباركود 261203-0001)، ثم تُزال العلامات بعد ذلك.
const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LATIN_RUN_RE = /[A-Za-z0-9]+(?:[-+.,/:][A-Za-z0-9]+)+/g;
const ISOLATE_MARKS_RE = /[\u2066-\u2069\u200E\u200F]/g;
function shapeText(str) {
  const s = String(str === undefined || str === null ? '' : str).trim();
  if (!s || !ARABIC_RE.test(s)) return s;
  const wrapped = s.replace(LATIN_RUN_RE, (m) => `\u2066${m}\u2069`);
  const reshaped = reshaper.convertArabic(wrapped);
  const reordered = bidi.getReorderedString(reshaped, bidi.getEmbeddingLevels(reshaped));
  return reordered.replace(ISOLATE_MARKS_RE, '');
}

// يجبر محرك الخط على عدم عكس ترتيب الحروف (النص يصله مرتباً مرئياً بالفعل).
// يُستدعى مرة واحدة بعد اختيار الخط، ولا يغير شيئاً في النصوص اللاتينية.
function forceLtrLayout(doc) {
  const pdfFont = doc._font;
  if (!pdfFont || typeof pdfFont.layoutRun !== 'function' || pdfFont.__ltrForced) return;
  pdfFont.__ltrForced = true;
  pdfFont.layoutRun = function (text, features) {
    const run = this.font.layout(text, features, null, null, 'ltr');
    for (let i = 0; i < run.positions.length; i++) {
      const position = run.positions[i];
      for (const key in position) {
        position[key] *= this.scale;
      }
      position.advanceWidth = run.glyphs[i].advanceWidth * this.scale;
    }
    return run;
  };
}

async function generateReportPdf(order, patient, lab, tests, verifyUrl) {
  const qrBuffer = await QRCode.toBuffer(verifyUrl, {
    width: 110,
    margin: 1,
    color: { dark: '#0f172a', light: '#ffffff' }
  });

  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 36,
        bufferPages: true,
        info: {
          Title: `Medical Report - ${order.barcode}`,
          Author: lab.nameEn || 'LabCore Pro',
          Subject: `Lab Report for ${patient ? patient.name : order.patientId}`
        }
      });

      const chunks = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      if (fs.existsSync(FONT_PATH)) {
        doc.registerFont('Tahoma', FONT_PATH);
        doc.font('Tahoma');
        forceLtrLayout(doc);
      }

      const pageW = doc.page.width - 72; // 595 - 72 = 523
      const leftX = 36;
      const rightX = 36 + pageW;

      // Header
      if (fs.existsSync(LOGO_PATH)) {
        try {
          doc.image(LOGO_PATH, rightX - 48, 34, { width: 46, height: 46 });
        } catch (_) {}
      }

      doc.fillColor('#0284c7').fontSize(15)
        .text(shapeText(lab.nameAr || 'معمل التحاليل الطبية'), leftX, 34, { width: pageW - 56, align: 'right' });
      doc.fillColor('#334155').fontSize(10)
        .text(lab.nameEn || 'Medical Laboratory', leftX, 53, { width: pageW - 56, align: 'right' });
      doc.fillColor('#64748b').fontSize(8)
        .text(shapeText(`ترخيص: ${lab.licenseNo || '-'} | مدير المعمل: ${lab.directorName || '-'}`), leftX, 68, { width: pageW - 56, align: 'right' });

      // Contact info on left
      doc.fillColor('#475569').fontSize(8)
        .text(shapeText(lab.address || ''), leftX, 38, { width: 190, align: 'left' })
        .text(`Tel: ${lab.phone || ''}`, leftX, 50, { width: 190, align: 'left' })
        .text(`Email: ${lab.email || ''}`, leftX, 62, { width: 190, align: 'left' });

      doc.moveTo(leftX, 88).lineTo(rightX, 88).lineWidth(1.5).strokeColor('#0284c7').stroke();

      // Patient Card
      const cardY = 96;
      doc.roundedRect(leftX, cardY, pageW, 56, 4).fillAndStroke('#f8fafc', '#cbd5e1');
      doc.fillColor('#0f172a').fontSize(9);

      const genderLabel = patient && patient.gender === 'female' ? (patient.isPregnant ? 'أنثى (حامل)' : 'أنثى') : 'ذكر';
      doc.text(shapeText(`اسم المريض: ${patient ? patient.name : '-'}`), leftX + 220, cardY + 8, { width: pageW - 230, align: 'right' });
      doc.text(shapeText(`السن / النوع: ${patient ? patient.age : '-'} سنة (${genderLabel})`), leftX + 220, cardY + 24, { width: pageW - 230, align: 'right' });
      doc.text(shapeText(`كود المريض: ${patient ? patient.id : order.patientId}`), leftX + 220, cardY + 40, { width: pageW - 230, align: 'right' });

      doc.text(shapeText(`رقم الطلب: ${order.id}`), leftX + 10, cardY + 8, { width: 200, align: 'left' });
      doc.text(shapeText(`الباركود: ${order.barcode}`), leftX + 10, cardY + 24, { width: 200, align: 'left' });
      const valDate = order.validatedAt ? new Date(order.validatedAt).toLocaleString('ar-EG') : new Date(order.createdAt).toLocaleString('ar-EG');
      doc.text(shapeText(`تاريخ الاعتماد: ${valDate}`), leftX + 10, cardY + 40, { width: 200, align: 'left' });

      let y = cardY + 68;

      // Column widths (RTL: Test/Param on right, then Result, Flag, Unit, Range on left)
      const cols = {
        range: { x: leftX, w: 98 },
        unit: { x: leftX + 98, w: 65 },
        flag: { x: leftX + 163, w: 72 },
        result: { x: leftX + 235, w: 98 },
        param: { x: leftX + 333, w: pageW - 333 }
      };

      const drawTableHeader = () => {
        doc.rect(leftX, y, pageW, 20).fillAndStroke('#e2e8f0', '#cbd5e1');
        doc.fillColor('#1e293b').fontSize(8.5);
        doc.text(shapeText('البند / التحليل'), cols.param.x + 4, y + 5, { width: cols.param.w - 8, align: 'right' });
        doc.text(shapeText('النتيجة'), cols.result.x + 4, y + 5, { width: cols.result.w - 8, align: 'center' });
        doc.text(shapeText('التقييم'), cols.flag.x + 4, y + 5, { width: cols.flag.w - 8, align: 'center' });
        doc.text(shapeText('الوحدة'), cols.unit.x + 4, y + 5, { width: cols.unit.w - 8, align: 'center' });
        doc.text(shapeText('المدى الطبيعي'), cols.range.x + 4, y + 5, { width: cols.range.w - 8, align: 'center' });
        y += 20;
      };

      for (const testId of (order.testsRequested || [])) {
        const testObj = tests.find((t) => t.id === testId);
        if (!testObj) continue;

        if (y > doc.page.height - 150) {
          doc.addPage();
          y = 36;
        }

        // Test Section Header
        doc.rect(leftX, y, pageW, 20).fill('#0284c7');
        doc.fillColor('#ffffff').fontSize(9.5)
          .text(shapeText(`${testObj.nameAr} (${testObj.nameEn || ''})`), leftX + 8, y + 4, { width: pageW - 16, align: 'right' });
        y += 20;

        drawTableHeader();

        const testResults = (order.results && order.results[testId]) || {};
        for (const param of (testObj.parameters || [])) {
          if (y > doc.page.height - 95) {
            doc.addPage();
            y = 36;
            drawTableHeader();
          }

          const rType = param.resultType || 'numeric';
          const normalChoice = param.normalChoice || 'سلبي';
          const customRanges = (testObj.referenceRanges || []).filter((r) => r.param_key === param.key);
          const range = LabRanges.selectReferenceRange(param, patient || {}, customRanges);
          const val = testResults[param.key];
          const meta = (order.resultMeta && order.resultMeta[testId] && order.resultMeta[testId][param.key]) || {};

          const evaluation = LabRanges.evaluateResult({
            value: val,
            min: range.min,
            max: range.max,
            criticalLow: param.criticalLow,
            criticalHigh: param.criticalHigh,
            resultType: rType,
            normalChoice,
            isNotPerformed: meta.isNotPerformed
          });
          const rangeText = LabRanges.formatRangeText(range.min, range.max, '', rType, normalChoice);

          const rowH = 20;
          doc.rect(leftX, y, pageW, rowH).strokeColor('#e2e8f0').lineWidth(0.5).stroke();

          // Param name
          doc.fillColor('#0f172a').fontSize(8.5)
            .text(shapeText(param.name), cols.param.x + 4, y + 5, { width: cols.param.w - 8, align: 'right', ellipsis: true });

          // Result
          const valDisplay = meta.isNotPerformed
            ? shapeText(`لم يُجرَ (${meta.notPerformedReason || 'ملغي'})`)
            : (val !== undefined && val !== '' ? shapeText(String(val)) : '-');
          doc.fillColor(evaluation.isCritical ? '#b91c1c' : (evaluation.status === 'HIGH' || evaluation.status === 'ABNORMAL' ? '#dc2626' : (evaluation.status === 'LOW' ? '#2563eb' : '#0f172a')))
            .fontSize(8.5)
            .text(valDisplay, cols.result.x + 4, y + 5, { width: cols.result.w - 8, align: 'center', ellipsis: true });

          // Flag
          let flagText = '-';
          let flagColor = '#475569';
          if (evaluation.isCritical) { flagText = 'CRITICAL'; flagColor = '#b91c1c'; }
          else if (evaluation.status === 'HIGH' || evaluation.status === 'ABNORMAL') { flagText = evaluation.badgeText || 'HIGH'; flagColor = '#dc2626'; }
          else if (evaluation.status === 'LOW') { flagText = 'LOW'; flagColor = '#2563eb'; }
          else if (evaluation.status === 'NORMAL') { flagText = 'NORMAL'; flagColor = '#059669'; }
          else if (evaluation.status === 'CANCELLED') { flagText = shapeText('لم يُجرَ'); flagColor = '#b45309'; }
          doc.fillColor(flagColor).fontSize(8).text(flagText, cols.flag.x + 4, y + 5, { width: cols.flag.w - 8, align: 'center' });

          // Unit
          doc.fillColor('#475569').fontSize(8).text(shapeText(param.unit || '-'), cols.unit.x + 4, y + 5, { width: cols.unit.w - 8, align: 'center', ellipsis: true });

          // Range
          doc.fillColor('#475569').fontSize(8).text(shapeText(rangeText || '-'), cols.range.x + 4, y + 5, { width: cols.range.w - 8, align: 'center', ellipsis: true });

          y += rowH;
        }
        y += 8;
      }

      if (order.doctorNotes) {
        if (y > doc.page.height - 140) {
          doc.addPage();
          y = 36;
        }
        doc.roundedRect(leftX, y, pageW, 38, 4).fillAndStroke('#fffbeb', '#f59e0b');
        doc.fillColor('#92400e').fontSize(8.5)
          .text(shapeText(`ملاحظات الاستشاري: ${order.doctorNotes}`), leftX + 8, y + 10, { width: pageW - 16, align: 'right' });
        y += 46;
      }

      // Footer / Stamp / QR
      if (y > doc.page.height - 135) {
        doc.addPage();
        y = 36;
      }
      const footerY = Math.max(y + 10, doc.page.height - 135);
      doc.moveTo(leftX, footerY).lineTo(rightX, footerY).dash(3, { space: 2 }).strokeColor('#cbd5e1').stroke().undash();

      // QR on left
      doc.image(qrBuffer, leftX, footerY + 8, { width: 64, height: 64 });
      doc.fillColor('#475569').fontSize(7)
        .text(shapeText('امسح للتحقق من التقرير'), leftX + 70, footerY + 14, { width: 150, align: 'left' })
        .text(`Code: ${order.verificationHash || order.id}`, leftX + 70, footerY + 28, { width: 170, align: 'left' });

      // Director signature on right
      if (lab.signatureHeading) {
        doc.fillColor('#1e293b').fontSize(9)
          .text(shapeText(lab.signatureHeading), rightX - 180, footerY + 10, { width: 180, align: 'center' });
      }
      doc.fillColor('#334155').fontSize(8.5)
        .text(shapeText(order.validatedBy || lab.directorName || ''), rightX - 180, footerY + 42, { width: 180, align: 'center' });
      if (lab.directorTitle) {
        doc.fillColor('#64748b').fontSize(7.5)
          .text(shapeText(lab.directorTitle), rightX - 180, footerY + 54, { width: 180, align: 'center' });
      }

      // Stamp in center
      doc.circle(leftX + pageW / 2, footerY + 40, 32).lineWidth(1.5).strokeColor('#0284c7').stroke();
      doc.fillColor('#0284c7').fontSize(7)
        .text(shapeText('معتمد رسمياً'), leftX + pageW / 2 - 28, footerY + 24, { width: 56, align: 'center' })
        .text(order.barcode, leftX + pageW / 2 - 28, footerY + 38, { width: 56, align: 'center' })
        .text('VALIDATED', leftX + pageW / 2 - 28, footerY + 50, { width: 56, align: 'center' });

      // Page numbers
      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i);
        // تخطي الهامش السفلي حتى لا يقفز رقم الصفحة إلى صفحة جديدة فارغة
        const oldBottom = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        doc.fillColor('#94a3b8').fontSize(7.5)
          .text(`${i + 1} / ${range.count}`, leftX, doc.page.height - 28, { width: pageW, align: 'center', lineBreak: false });
        doc.page.margins.bottom = oldBottom;
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = { generateReportPdf, shapeText };
