/**
 * نظام إدارة المختبرات الطبية - LabCore Pro
 * شاشة التحقق من صحة التقارير الطبية عبر QR أو رمز التحقق
 */

window.VerifyComponent = {
  render(initialCode = '') {
    const container = document.getElementById("view-verify");
    if (!container) return;

    const urlCode = new URLSearchParams(window.location.search).get('verify') || '';
    const code = initialCode || urlCode;

    container.innerHTML = `
      <div class="card" style="max-width:640px; margin:0 auto; padding:24px;">
        <div class="card-header">
          <h3 class="card-title">
            <i data-lucide="qr-code"></i>
            <span>التحقق من صحة التقرير الطبي</span>
          </h3>
        </div>
        <p style="font-size:0.86rem; color:var(--text-muted); margin-bottom:16px;">
          أدخل رمز التحقق المطبوع أسفل الـ QR Code أو رقم الطلب أو الباركود للتأكد من اعتماد التقرير رسمياً.
        </p>

        <form id="verify-report-form" style="display:flex; gap:10px; flex-wrap:wrap; margin-bottom:18px;">
          <input type="text" id="verify-code-input" class="form-control" style="flex:1; min-width:220px; direction:ltr;"
            placeholder="مثال: VRF-... أو ORD-2026-0001" value="${code.replace(/"/g, '&quot;')}" required />
          <button type="submit" class="btn btn-primary">
            <i data-lucide="search-check"></i>
            <span>تحقق الآن</span>
          </button>
        </form>

        <div id="verify-result-box"></div>
      </div>
    `;

    if (window.lucide) window.lucide.createIcons();

    const form = document.getElementById("verify-report-form");
    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const val = document.getElementById("verify-code-input").value.trim();
        if (val) await this.lookupCode(val);
      });
    }

    if (code) {
      this.lookupCode(code);
    }
  },

  async lookupCode(code) {
    const box = document.getElementById("verify-result-box");
    if (!box) return;
    box.innerHTML = `<div style="padding:14px; color:var(--text-muted);">جاري التحقق من السيرفر...</div>`;
    try {
      const res = await fetch(`/api/verify/${encodeURIComponent(code)}`);
      const data = await res.json();
      if (!res.ok) {
        box.innerHTML = `
          <div style="padding:16px; border-radius:var(--radius-sm); background:#fef2f2; border:1px solid #fecaca; color:#b91c1c;">
            <strong>❌ تقرير غير موجود:</strong> ${data.error || 'الرمز غير مطابق لأي تقرير مسجل.'}
          </div>
        `;
        return;
      }

      if (data.valid) {
        box.innerHTML = `
          <div style="padding:18px; border-radius:var(--radius-sm); background:#ecfdf5; border:1px solid #a7f3d0; color:#065f46;">
            <div style="font-size:1.05rem; font-weight:800; margin-bottom:10px;">✅ تقرير طبي معتمد وصحيح</div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:8px; font-size:0.86rem;">
              <div><strong>المعمل:</strong> ${data.labNameAr}</div>
              <div><strong>اسم المريض:</strong> ${data.patientName}</div>
              <div><strong>رقم الطلب:</strong> <span style="font-family:var(--font-mono);">${data.orderId}</span></div>
              <div><strong>الباركود:</strong> <span style="font-family:var(--font-mono);">${data.barcode}</span></div>
              <div><strong>المعتمد:</strong> ${data.validatedBy || '-'}</div>
              <div><strong>تاريخ الاعتماد:</strong> ${data.validatedAt ? new Date(data.validatedAt).toLocaleString('ar-EG') : '-'}</div>
              <div><strong>عدد التحاليل:</strong> ${data.testsCount}</div>
              <div><strong>رمز التوثيق:</strong> <span style="font-family:var(--font-mono);">${data.verificationHash}</span></div>
            </div>
          </div>
        `;
      } else {
        box.innerHTML = `
          <div style="padding:16px; border-radius:var(--radius-sm); background:#fffbeb; border:1px solid #fde68a; color:#92400e;">
            <strong>⚠ تقرير مسودة (غير معتمد بعد):</strong> الطلب <span style="font-family:var(--font-mono);">${data.orderId}</span> للمريض <strong>${data.patientName}</strong> حالته الحالية (${data.status}) ولم يتم اعتماده رسمياً بعد.
          </div>
        `;
      }
    } catch (err) {
      box.innerHTML = `<div style="padding:14px; color:var(--danger);">تعذر الاتصال بالسيرفر للتحقق.</div>`;
    }
  }
};
