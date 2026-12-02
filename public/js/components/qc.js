/**
 * شاشة استيراد ملفات الأجهزة ومراقبة الجودة (Analyzer CSV/TSV Import & Levey-Jennings QC)
 */
window.QcComponent = {
  activeTab: 'import', // 'import' | 'levey'
  previewData: null,

  render() {
    const container = document.getElementById('view-qc');
    if (!container) return;

    const tests = window.store.state.tests || [];

    container.innerHTML = `
      <div class="card">
        <div class="card-header" style="flex-wrap:wrap; gap:10px;">
          <div class="card-title">
            <i data-lucide="activity" style="color:var(--primary);"></i>
            <span>مراقبة الجودة واستيراد ملفات الأجهزة (QC & Analyzer Import)</span>
          </div>
          <div style="display:flex; gap:8px;">
            <button id="qc-tab-import" class="btn btn-sm ${this.activeTab === 'import' ? 'btn-primary' : 'btn-outline'}">استيراد CSV/TSV من الأجهزة</button>
            <button id="qc-tab-levey" class="btn btn-sm ${this.activeTab === 'levey' ? 'btn-primary' : 'btn-outline'}">مراقبة الجودة (Levey-Jennings)</button>
          </div>
        </div>

        <!-- 1. استيراد ملفات الأجهزة CSV/TSV -->
        <div id="qc-panel-import" style="display:${this.activeTab === 'import' ? 'block' : 'none'};">
          <div style="background:var(--bg-tertiary); padding:12px 14px; border-radius:var(--radius-md); margin-bottom:16px; font-size:0.84rem; color:var(--text-secondary);">
            <strong>خطة استيراد نتائج الأجهزة بدون ربط مباشر:</strong>
            يُصدّر جهاز التحليل ملف <code>CSV</code> أو <code>TSV</code>، ثم يحدد المستخدم أعمدة (الباركود، كود التحليل، القيمة) ويحفظ القالب للجهاز، ثم يعاين الصفوف المطابقة وغير المطابقة، وعند التأكيد تُحفظ القيم المطابقة <strong>كمسودات فقط</strong> للمراجعة والاعتماد اليدوي (لا يُعتمد أي تقرير تلقائياً).
          </div>

          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:10px; margin-bottom:12px;">
            <div class="form-group">
              <label class="form-label">اسم الجهاز</label>
              <input type="text" id="imp-device-name" class="form-control" value="Mindray BC-5000" />
            </div>
            <div class="form-group">
              <label class="form-label">عمود الباركود</label>
              <input type="text" id="imp-col-barcode" class="form-control" value="barcode" dir="ltr" />
            </div>
            <div class="form-group">
              <label class="form-label">عمود كود التحليل</label>
              <input type="text" id="imp-col-code" class="form-control" value="test_code" dir="ltr" />
            </div>
            <div class="form-group">
              <label class="form-label">عمود النتيجة</label>
              <input type="text" id="imp-col-value" class="form-control" value="value" dir="ltr" />
            </div>
            <div class="form-group">
              <label class="form-label">الفاصل (Delimiter)</label>
              <select id="imp-delimiter" class="form-control">
                <option value=",">فاصلة (CSV ,)</option>
                <option value=";">فاصلة منقوطة (;)</option>
                <option value="tab">Tab (TSV)</option>
              </select>
            </div>
          </div>

          <div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin-bottom:10px;">
            <input type="file" id="imp-file-input" accept=".csv,.tsv,.txt" class="form-control" style="max-width:300px;" />
            <button id="btn-save-mapping" class="btn btn-outline btn-sm">حفظ قالب الجهاز</button>
          </div>

          <div class="form-group" style="margin-bottom:12px;">
            <label class="form-label">محتوى ملف CSV / TSV (يمكنك اللصق مباشرة أو رفع ملف)</label>
            <textarea id="imp-csv-text" class="form-control" rows="5" dir="ltr" placeholder="barcode,test_code,value&#10;261202-0015,hb,14.2"></textarea>
          </div>

          <button id="btn-preview-import" class="btn btn-primary btn-sm">معاينة المطابقة قبل الحفظ</button>
          <div id="imp-preview-result" style="margin-top:16px;"></div>
        </div>

        <!-- 2. مخطط Levey-Jennings لمراقبة الجودة -->
        <div id="qc-panel-levey" style="display:${this.activeTab === 'levey' ? 'block' : 'none'};">
          <form id="qc-log-form" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:10px; align-items:end; background:var(--bg-tertiary); padding:14px; border-radius:var(--radius-md); margin-bottom:16px;">
            <div class="form-group" style="margin:0;">
              <label class="form-label">التحليل</label>
              <select id="qc-test-id" class="form-control">
                ${tests.map(t => `<option value="${t.id}" ${t.id === 'test-cbc' ? 'selected' : ''}>${t.nameAr} (${t.code})</option>`).join('')}
              </select>
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label">كود المتغير</label>
              <input type="text" id="qc-param-key" class="form-control" value="hb" dir="ltr" required />
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label">اسم الكنترول</label>
              <input type="text" id="qc-control-name" class="form-control" value="Normal Control" required />
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label">التاريخ</label>
              <input type="date" id="qc-date" class="form-control" value="${new Date().toISOString().slice(0, 10)}" required />
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label">القيمة</label>
              <input type="number" step="any" id="qc-value" class="form-control" required />
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label">المتوسط (Mean)</label>
              <input type="number" step="any" id="qc-mean" class="form-control" value="14.0" required />
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label">الانحراف (SD)</label>
              <input type="number" step="any" id="qc-sd" class="form-control" value="0.5" required />
            </div>
            <button type="submit" class="btn btn-primary btn-sm" style="height:38px;">تسجيل قراءة QC</button>
          </form>

          <div id="qc-chart-container"></div>
        </div>
      </div>
    `;

    if (window.lucide) window.lucide.createIcons();

    document.getElementById('qc-tab-import').onclick = () => { this.activeTab = 'import'; this.render(); };
    document.getElementById('qc-tab-levey').onclick = () => { this.activeTab = 'levey'; this.render(); };

    document.getElementById('imp-file-input')?.addEventListener('change', (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => { document.getElementById('imp-csv-text').value = reader.result; };
      reader.readAsText(f);
    });

    document.getElementById('btn-save-mapping')?.addEventListener('click', async () => {
      try {
        await window.store.apiFetch('/api/qc/mappings', {
          method: 'POST',
          body: JSON.stringify({
            deviceName: document.getElementById('imp-device-name').value.trim(),
            barcodeCol: document.getElementById('imp-col-barcode').value.trim(),
            testCodeCol: document.getElementById('imp-col-code').value.trim(),
            valueCol: document.getElementById('imp-col-value').value.trim(),
            delimiter: document.getElementById('imp-delimiter').value
          })
        });
        window.app.showToast('تم حفظ قالب أعمدة الجهاز بنجاح', 'success');
      } catch (err) { window.app.showToast(err.message, 'error'); }
    });

    document.getElementById('btn-preview-import')?.addEventListener('click', async () => {
      try {
        const res = await window.store.apiFetch('/api/qc/import-preview', {
          method: 'POST',
          body: JSON.stringify({
            csvText: document.getElementById('imp-csv-text').value,
            barcodeCol: document.getElementById('imp-col-barcode').value.trim(),
            testCodeCol: document.getElementById('imp-col-code').value.trim(),
            valueCol: document.getElementById('imp-col-value').value.trim(),
            delimiter: document.getElementById('imp-delimiter').value
          })
        });
        this.previewData = res;
        this.renderPreview();
      } catch (err) { window.app.showToast(err.message, 'error'); }
    });

    document.getElementById('qc-log-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await window.store.apiFetch('/api/qc/logs', {
          method: 'POST',
          body: JSON.stringify({
            testId: document.getElementById('qc-test-id').value,
            paramKey: document.getElementById('qc-param-key').value.trim(),
            controlName: document.getElementById('qc-control-name').value.trim(),
            controlDate: document.getElementById('qc-date').value,
            value: Number(document.getElementById('qc-value').value),
            mean: Number(document.getElementById('qc-mean').value),
            sd: Number(document.getElementById('qc-sd').value)
          })
        });
        window.app.showToast(res.outOf2SD ? `⚠ تحذير: القراءة خارج ±2 SD (Z=${res.zScore})` : 'تم تسجيل قراءة QC بنجاح', res.outOf2SD ? 'error' : 'success');
        this.loadQcChart();
      } catch (err) { window.app.showToast(err.message, 'error'); }
    });

    if (this.activeTab === 'levey') {
      this.loadQcChart();
    }
  },

  renderPreview() {
    const box = document.getElementById('imp-preview-result');
    if (!box || !this.previewData) return;
    const { matched, unmatched } = this.previewData;
    box.innerHTML = `
      <div style="display:flex; gap:12px; margin-bottom:12px; flex-wrap:wrap;">
        <span class="badge badge-success">صفوف مطابقة: ${matched.length}</span>
        <span class="badge badge-danger">صفوف غير مطابقة: ${unmatched.length}</span>
      </div>
      ${matched.length > 0 ? `
        <div style="margin-bottom:14px;">
          <table class="data-table">
            <thead><tr><th>السطر</th><th>الباركود</th><th>رقم الطلب</th><th>كود التحليل</th><th>القيمة</th></tr></thead>
            <tbody>
              ${matched.map(m => `<tr><td>${m.line}</td><td dir="ltr">${m.barcode}</td><td dir="ltr">${m.orderId}</td><td dir="ltr">${m.testCode}</td><td dir="ltr"><strong>${m.value}</strong></td></tr>`).join('')}
            </tbody>
          </table>
          <button id="btn-confirm-import" class="btn btn-primary btn-sm" style="margin-top:10px;">تأكيد حفظ (${matched.length}) نتائج مطابقة كمسودة</button>
        </div>
      ` : ''}
      ${unmatched.length > 0 ? `
        <div>
          <h5 style="color:var(--danger); margin-bottom:6px;">الصفوف غير المطابقة (لن يتم حفظها):</h5>
          <table class="data-table">
            <thead><tr><th>السطر</th><th>الباركود</th><th>الكود</th><th>القيمة</th><th>السبب</th></tr></thead>
            <tbody>
              ${unmatched.map(u => `<tr><td>${u.line}</td><td dir="ltr">${u.barcode}</td><td dir="ltr">${u.testCode}</td><td dir="ltr">${u.value}</td><td style="color:var(--danger);">${u.reason}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      ` : ''}
    `;

    document.getElementById('btn-confirm-import')?.addEventListener('click', async () => {
      try {
        const res = await window.store.apiFetch('/api/qc/import-confirm', {
          method: 'POST',
          body: JSON.stringify({
            items: matched,
            deviceName: document.getElementById('imp-device-name').value.trim()
          })
        });
        await window.store.refreshAll();
        window.app.showToast(`تم حفظ ${res.savedCount} نتيجة كمسودات بانتظار المراجعة والاعتماد`, 'success');
        box.innerHTML = '';
      } catch (err) { window.app.showToast(err.message, 'error'); }
    });
  },

  async loadQcChart() {
    const box = document.getElementById('qc-chart-container');
    if (!box) return;
    const testId = document.getElementById('qc-test-id')?.value || 'test-cbc';
    const paramKey = document.getElementById('qc-param-key')?.value.trim() || 'hb';
    try {
      const { logs } = await window.store.apiFetch(`/api/qc/logs?testId=${encodeURIComponent(testId)}&paramKey=${encodeURIComponent(paramKey)}`);
      if (!logs || logs.length === 0) {
        box.innerHTML = `<div style="padding:20px; text-align:center; color:var(--text-muted);">لا توجد قراءات QC مسجلة لهذا التحليل بعد.</div>`;
        return;
      }

      const warnings = logs.filter(l => l.outOf2SD);
      const W = 760, H = 260, padL = 54, padR = 20, padT = 20, padB = 34;
      const plotW = W - padL - padR;
      const plotH = H - padT - padB;
      const yForZ = (z) => {
        const clamped = Math.max(-3.5, Math.min(3.5, z));
        return padT + ((3.5 - clamped) / 7) * plotH;
      };
      const xForIdx = (i) => logs.length === 1 ? padL + plotW / 2 : padL + (i / (logs.length - 1)) * plotW;

      const pointsStr = logs.map((l, i) => `${xForIdx(i)},${yForZ(l.zScore)}`).join(' ');
      const sdLines = [
        { z: 3, lbl: '+3 SD', col: '#dc2626', dash: '4,4' },
        { z: 2, lbl: '+2 SD', col: '#f59e0b', dash: '4,4' },
        { z: 1, lbl: '+1 SD', col: '#94a3b8', dash: '2,4' },
        { z: 0, lbl: 'Mean', col: '#059669', dash: '' },
        { z: -1, lbl: '-1 SD', col: '#94a3b8', dash: '2,4' },
        { z: -2, lbl: '-2 SD', col: '#f59e0b', dash: '4,4' },
        { z: -3, lbl: '-3 SD', col: '#dc2626', dash: '4,4' }
      ];

      box.innerHTML = `
        ${warnings.length > 0 ? `
          <div style="padding:10px 14px; margin-bottom:12px; border:1px solid var(--danger); background:var(--danger-light); color:var(--danger-text); border-radius:var(--radius-sm); font-size:0.86rem;">
            <strong>⚠ تحذير مراقبة الجودة (خارج ±2 SD):</strong> توجد ${warnings.length} قراءة خارج النطاق المقبول (${warnings.map(w => `${w.control_date}: ${w.value} [Z=${w.zScore}]`).join(' | ')})
          </div>
        ` : ''}
        <div style="overflow-x:auto; background:#fff; border:1px solid #cbd5e1; border-radius:8px; padding:10px; margin-bottom:14px;">
          <svg viewBox="0 0 ${W} ${H}" dir="ltr" style="width:100%; max-width:${W}px; height:auto; display:block; margin:0 auto; direction:ltr;">
            ${sdLines.map(s => {
              const yy = yForZ(s.z);
              return `
                <line x1="${padL}" y1="${yy}" x2="${W - padR}" y2="${yy}" stroke="${s.col}" stroke-width="${s.z === 0 ? 1.8 : 1}" stroke-dasharray="${s.dash}" />
                <text x="6" y="${yy + 4}" font-size="10" fill="${s.col}" font-family="monospace">${s.lbl}</text>
              `;
            }).join('')}
            <polyline fill="none" stroke="#0284c7" stroke-width="2" points="${pointsStr}" />
            ${logs.map((l, i) => {
              const cx = xForIdx(i);
              const cy = yForZ(l.zScore);
              return `<circle cx="${cx}" cy="${cy}" r="5" fill="${l.outOf2SD ? '#dc2626' : '#0284c7'}" stroke="#fff" stroke-width="1.5"><title>${l.control_date}: ${l.value} (Z=${l.zScore})</title></circle>`;
            }).join('')}
          </svg>
        </div>
        <div class="table-responsive">
          <table class="data-table">
            <thead><tr><th>التاريخ</th><th>الكنترول</th><th>القيمة</th><th>Mean</th><th>SD</th><th>Z-Score</th><th>الحالة</th></tr></thead>
            <tbody>
              ${logs.map(l => `
                <tr>
                  <td dir="ltr">${l.control_date}</td>
                  <td>${l.control_name}</td>
                  <td dir="ltr"><strong>${l.value}</strong></td>
                  <td dir="ltr">${l.mean}</td>
                  <td dir="ltr">${l.sd}</td>
                  <td dir="ltr">${l.zScore}</td>
                  <td><span class="badge ${l.outOf2SD ? 'badge-danger' : 'badge-success'}">${l.outOf2SD ? '⚠ خارج ±2 SD' : 'مقبول'}</span></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    } catch (err) {
      box.innerHTML = `<div style="color:var(--danger);">${err.message}</div>`;
    }
  }
};
