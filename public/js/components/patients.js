/**
 * شاشة المرضى وملف المريض الكامل وتاريخ النتائج (Patients & Order Management Component)
 */
window.PatientsComponent = {
  searchQuery: '',
  currentPage: 1,
  pageSize: 15,
  selectedPatientId: null,
  selectedHistoryKey: '',

  render() {
    const container = document.getElementById('view-patients');
    if (!container) return;

    if (this.selectedPatientId) {
      this.renderPatientFile(container, this.selectedPatientId);
      return;
    }

    const patients = window.store.state.patients || [];
    const orders = window.store.state.orders || [];
    const q = this.searchQuery.trim().toLowerCase();

    const filtered = patients.filter(p =>
      !q ||
      (p.name && p.name.toLowerCase().includes(q)) ||
      (p.phone && p.phone.includes(q)) ||
      (p.id && p.id.toLowerCase().includes(q))
    );

    const totalPages = Math.max(1, Math.ceil(filtered.length / this.pageSize));
    if (this.currentPage > totalPages) this.currentPage = totalPages;
    const start = (this.currentPage - 1) * this.pageSize;
    const pageRows = filtered.slice(start, start + this.pageSize);

    container.innerHTML = `
      <div class="card">
        <div class="card-header" style="flex-wrap:wrap; gap:10px;">
          <div class="card-title">
            <i data-lucide="users" style="color:var(--primary);"></i>
            <span>سجل المرضى (${filtered.length})</span>
          </div>
          <input type="text" id="patients-search-input" class="form-control" style="max-width:300px;" placeholder="بحث بالاسم أو الهاتف أو الكود..." value="${this.searchQuery}" />
        </div>

        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th>كود المريض</th>
                <th>الاسم</th>
                <th>السن / النوع</th>
                <th>الهاتف</th>
                <th>عدد الزيارات</th>
                <th>آخر زيارة</th>
                <th style="text-align:center;">إجراء</th>
              </tr>
            </thead>
            <tbody>
              ${pageRows.length === 0 ? `<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--text-muted);">لا يوجد مرضى مطابقون.</td></tr>` : pageRows.map(p => {
                const pOrders = orders.filter(o => o.patientId === p.id);
                const lastVisit = pOrders[0] ? new Date(pOrders[0].createdAt).toLocaleDateString('ar-EG') : '-';
                return `
                  <tr>
                    <td><code>${p.id}</code></td>
                    <td><strong>${p.name}</strong></td>
                    <td>${p.age} سنة (${p.gender === 'male' ? 'ذكر' : 'أنثى'})</td>
                    <td>${p.phone || '-'}</td>
                    <td><span class="badge badge-info">${pOrders.length}</span></td>
                    <td>${lastVisit}</td>
                    <td style="text-align:center;">
                      <button class="btn btn-primary btn-sm btn-open-patient-file" data-id="${p.id}">ملف المريض</button>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>

        ${totalPages > 1 ? `
          <div style="display:flex; justify-content:center; gap:8px; margin-top:16px;">
            <button id="btn-pat-prev" class="btn btn-outline btn-sm" ${this.currentPage <= 1 ? 'disabled' : ''}>السابق</button>
            <span style="align-self:center; font-size:0.85rem;">صفحة ${this.currentPage} من ${totalPages}</span>
            <button id="btn-pat-next" class="btn btn-outline btn-sm" ${this.currentPage >= totalPages ? 'disabled' : ''}>التالي</button>
          </div>
        ` : ''}
      </div>
    `;

    if (window.lucide) window.lucide.createIcons();

    const searchInput = document.getElementById('patients-search-input');
    searchInput?.addEventListener('input', (e) => {
      this.searchQuery = e.target.value;
      this.currentPage = 1;
      this.render();
      const inp = document.getElementById('patients-search-input');
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    });

    container.querySelectorAll('.btn-open-patient-file').forEach(btn => {
      btn.addEventListener('click', () => {
        this.selectedPatientId = btn.getAttribute('data-id');
        this.selectedHistoryKey = '';
        this.render();
      });
    });

    document.getElementById('btn-pat-prev')?.addEventListener('click', () => { this.currentPage--; this.render(); });
    document.getElementById('btn-pat-next')?.addEventListener('click', () => { this.currentPage++; this.render(); });
  },

  async renderPatientFile(container, patientId) {
    const patient = window.store.getPatient(patientId);
    if (!patient) {
      this.selectedPatientId = null;
      this.render();
      return;
    }

    const orders = (window.store.state.orders || []).filter(o => o.patientId === patientId);
    let historyRows = [];
    try {
      const res = await window.store.apiFetch(`/api/patients/${encodeURIComponent(patientId)}/history`);
      historyRows = res.history || [];
    } catch {}

    // تجميع المعاملات الرقمية المتكررة للرسم البياني
    const tests = window.store.state.tests || [];
    const seriesMap = new Map();
    for (const h of historyRows) {
      const val = parseFloat(h.value);
      if (isNaN(val)) continue;
      const t = tests.find(x => x.id === h.test_id);
      const p = t?.parameters?.find(x => x.key === h.param_key);
      const key = `${h.test_id}::${h.param_key}`;
      if (!seriesMap.has(key)) {
        seriesMap.set(key, { key, label: `${t ? t.code : h.test_id} - ${p ? p.name : h.param_key}`, points: [] });
      }
      seriesMap.get(key).points.push({ date: h.created_at, value: val, orderId: h.order_id });
    }
    const seriesList = [...seriesMap.values()];
    if (!this.selectedHistoryKey && seriesList.length > 0) {
      this.selectedHistoryKey = seriesList[0].key;
    }
    const activeSeries = seriesList.find(s => s.key === this.selectedHistoryKey) || null;

    container.innerHTML = `
      <div class="card">
        <div class="card-header" style="flex-wrap:wrap; gap:10px;">
          <div class="card-title">
            <i data-lucide="folder-heart" style="color:var(--primary);"></i>
            <span>ملف المريض: ${patient.name} (${patient.id})</span>
          </div>
          <button id="btn-back-patients" class="btn btn-outline btn-sm">العودة لقائمة المرضى</button>
        </div>

        <form id="edit-patient-file-form" class="form-grid" style="margin-bottom:20px; background:var(--bg-tertiary); padding:14px; border-radius:var(--radius-md);">
          <div class="form-group">
            <label class="form-label">الاسم *</label>
            <input type="text" id="pf-name" class="form-control" value="${patient.name}" required />
          </div>
          <div class="form-group">
            <label class="form-label">السن *</label>
            <input type="number" id="pf-age" class="form-control" value="${patient.age}" required />
          </div>
          <div class="form-group">
            <label class="form-label">النوع *</label>
            <select id="pf-gender" class="form-control">
              <option value="male" ${patient.gender === 'male' ? 'selected' : ''}>ذكر</option>
              <option value="female" ${patient.gender === 'female' ? 'selected' : ''}>أنثى</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">الهاتف</label>
            <input type="tel" id="pf-phone" class="form-control" value="${patient.phone || ''}" />
          </div>
          <div class="form-group">
            <label class="form-label">الطبيب المعالج</label>
            <input type="text" id="pf-doctor" class="form-control" value="${patient.doctor || ''}" />
          </div>
          <div class="form-group" style="display:flex; align-items:flex-end; gap:10px;">
            ${patient.gender === 'female' ? `
              <label style="display:flex; align-items:center; gap:6px; margin-bottom:10px;">
                <input type="checkbox" id="pf-pregnant" ${patient.isPregnant ? 'checked' : ''} />
                <span>حامل (Pregnancy)</span>
              </label>
            ` : ''}
            <button type="submit" class="btn btn-primary btn-sm">حفظ بيانات المريض</button>
          </div>
        </form>

        <h4 style="margin-bottom:10px;">سجل الزيارات والطلبات (${orders.length})</h4>
        <div class="table-responsive" style="margin-bottom:24px;">
          <table class="data-table">
            <thead>
              <tr>
                <th>رقم الطلب / الباركود</th>
                <th>التاريخ</th>
                <th>الصافي / المدفوع</th>
                <th>الحالة</th>
                <th style="text-align:center;">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              ${orders.length === 0 ? `<tr><td colspan="5" style="text-align:center;">لا توجد زيارات</td></tr>` : orders.map(o => `
                <tr>
                  <td><strong>${o.id}</strong><br><small>${o.barcode}</small></td>
                  <td>${new Date(o.createdAt).toLocaleDateString('ar-EG')}</td>
                  <td>${o.netAmount} ج.م <small style="color:var(--success);">(صافي مدفوع: ${o.netPaid})</small></td>
                  <td><span class="badge ${o.status === 'validated' ? 'badge-success' : (o.status === 'cancelled' ? 'badge-danger' : 'badge-info')}">${o.status === 'validated' ? 'معتمد' : (o.status === 'cancelled' ? 'ملغي' : (o.status === 'completed' ? 'مكتمل' : 'قيد الفحص'))}</span></td>
                  <td style="text-align:center;">
                    <div style="display:inline-flex; gap:6px; flex-wrap:wrap; justify-content:center;">
                      <button class="btn btn-outline btn-xs btn-pf-report" data-id="${o.id}">التقرير</button>
                      ${o.status !== 'validated' && o.status !== 'cancelled' && window.store.hasPermission('edit_order') ? `<button class="btn btn-outline btn-xs btn-pf-edit-order" data-id="${o.id}">تعديل</button>` : ''}
                      ${o.status !== 'cancelled' && window.store.hasPermission('cancel_order') ? `<button class="btn btn-outline btn-xs btn-pf-cancel-order" data-id="${o.id}" style="color:var(--danger);">إلغاء</button>` : ''}
                      ${o.netPaid > 0 && window.store.hasPermission('refund_payment') ? `<button class="btn btn-outline btn-xs btn-pf-refund-order" data-id="${o.id}" style="color:var(--warning);">استرداد</button>` : ''}
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <h4 style="margin-bottom:10px;">تاريخ النتائج الرقمية والمخطط البياني</h4>
        ${seriesList.length === 0 ? `<p style="color:var(--text-muted); font-size:0.85rem;">لا توجد نتائج رقمية مسجلة بعد لهذا المريض.</p>` : `
          <div style="margin-bottom:12px;">
            <select id="pf-history-select" class="form-control" style="max-width:360px;">
              ${seriesList.map(s => `<option value="${s.key}" ${s.key === this.selectedHistoryKey ? 'selected' : ''}>${s.label} (${s.points.length} قراءة)</option>`).join('')}
            </select>
          </div>
          ${activeSeries ? this.renderSvgHistoryChart(activeSeries) : ''}
        `}
      </div>
    `;

    if (window.lucide) window.lucide.createIcons();

    document.getElementById('btn-back-patients')?.addEventListener('click', () => {
      this.selectedPatientId = null;
      this.render();
    });

    document.getElementById('edit-patient-file-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await window.store.updatePatient(patient.id, {
          name: document.getElementById('pf-name').value,
          age: document.getElementById('pf-age').value,
          gender: document.getElementById('pf-gender').value,
          phone: document.getElementById('pf-phone').value,
          doctor: document.getElementById('pf-doctor').value,
          isPregnant: document.getElementById('pf-pregnant')?.checked || false
        });
        window.app.showToast('تم تحديث بيانات المريض بنجاح', 'success');
        this.render();
      } catch (err) {
        window.app.showToast(err.message, 'error');
      }
    });

    document.getElementById('pf-history-select')?.addEventListener('change', (e) => {
      this.selectedHistoryKey = e.target.value;
      this.render();
    });

    container.querySelectorAll('.btn-pf-report').forEach(b => b.addEventListener('click', () => window.store.setView('medical-report', b.getAttribute('data-id'))));
    container.querySelectorAll('.btn-pf-edit-order').forEach(b => b.addEventListener('click', () => this.showEditOrderModal(b.getAttribute('data-id'))));
    container.querySelectorAll('.btn-pf-cancel-order').forEach(b => b.addEventListener('click', () => this.showCancelOrderModal(b.getAttribute('data-id'))));
    container.querySelectorAll('.btn-pf-refund-order').forEach(b => b.addEventListener('click', () => this.showRefundModal(b.getAttribute('data-id'))));
  },

  renderSvgHistoryChart(series) {
    const pts = series.points;
    const w = 520;
    const h = 140;
    const pad = 24;
    const vals = pts.map(p => p.value);
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const span = maxV - minV || 1;

    const coords = pts.map((p, i) => {
      const x = pts.length === 1 ? w / 2 : pad + (i / (pts.length - 1)) * (w - pad * 2);
      const y = h - pad - ((p.value - minV) / span) * (h - pad * 2);
      return { x, y, ...p };
    });

    const polyPoints = coords.map(c => `${c.x},${c.y}`).join(' ');

    return `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:16px; align-items:start;">
        <div style="background:var(--bg-tertiary); padding:10px; border-radius:var(--radius-md); border:1px solid var(--border-color); overflow-x:auto;">
          <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="max-width:100%; height:auto;">
            <polyline fill="none" stroke="#0284c7" stroke-width="2.5" points="${polyPoints}" />
            ${coords.map(c => `
              <circle cx="${c.x}" cy="${c.y}" r="4.5" fill="#0284c7" />
              <text x="${c.x}" y="${c.y - 8}" text-anchor="middle" font-size="11" fill="currentColor">${c.value}</text>
            `).join('')}
          </svg>
        </div>
        <div class="table-responsive">
          <table class="data-table">
            <thead><tr><th>التاريخ</th><th>الطلب</th><th>القيمة</th></tr></thead>
            <tbody>
              ${pts.map(p => `<tr><td>${new Date(p.date).toLocaleDateString('ar-EG')}</td><td><code>${p.orderId}</code></td><td><bdi dir="ltr">${p.value}</bdi></td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  showEditOrderModal(orderId) {
    const order = window.store.getOrder(orderId);
    if (!order) return;
    const tests = window.store.state.tests || [];
    const selected = new Set(order.requestedItems || []);

    const modalTitle = document.getElementById('modal-title');
    const modalBody = document.getElementById('modal-body');
    const modalFooter = document.getElementById('modal-footer');
    modalTitle.innerHTML = `تعديل الحجز (${order.id})`;
    modalBody.innerHTML = `
      <div class="form-group">
        <label class="form-label">قيمة الخصم (ج.م)</label>
        <input type="number" id="edit-ord-disc" class="form-control" value="${order.discountAmount || 0}" min="0" />
      </div>
      <div style="max-height:240px; overflow-y:auto; border:1px solid var(--border-color); padding:10px; border-radius:6px;">
        ${tests.map(t => `
          <label style="display:flex; justify-content:space-between; padding:4px 0;">
            <span><input type="checkbox" class="chk-edit-ord-test" value="${t.id}" ${selected.has(t.id) ? 'checked' : ''} /> ${t.nameAr} (${t.code})</span>
            <strong>${t.price} ج.م</strong>
          </label>
        `).join('')}
      </div>
    `;
    modalFooter.innerHTML = `
      <button type="button" id="btn-save-edit-ord" class="btn btn-primary btn-sm">حفظ التعديل</button>
      <button type="button" id="btn-cancel-edit-ord" class="btn btn-outline btn-sm">إلغاء</button>
    `;
    window.app.openModal();
    document.getElementById('btn-cancel-edit-ord').onclick = () => window.app.closeModal();
    document.getElementById('btn-save-edit-ord').onclick = async () => {
      const testIds = [...document.querySelectorAll('.chk-edit-ord-test:checked')].map(c => c.value);
      const discountValue = parseFloat(document.getElementById('edit-ord-disc').value) || 0;
      try {
        await window.store.apiFetch(`/api/orders/${encodeURIComponent(orderId)}`, {
          method: 'PUT',
          body: JSON.stringify({ testIds, discountType: 'fixed', discountValue })
        });
        await window.store.refreshAll();
        window.app.closeModal();
        window.app.showToast('تم تعديل الحجز وإعادة احتساب الإجماليات', 'success');
        this.render();
      } catch (err) {
        window.app.showToast(err.message, 'error');
      }
    };
  },

  showCancelOrderModal(orderId) {
    const modalTitle = document.getElementById('modal-title');
    const modalBody = document.getElementById('modal-body');
    const modalFooter = document.getElementById('modal-footer');
    modalTitle.innerHTML = `إلغاء الحجز (${orderId})`;
    modalBody.innerHTML = `
      <div class="form-group">
        <label class="form-label">سبب الإلغاء (إجباري) *</label>
        <input type="text" id="cancel-ord-reason" class="form-control" placeholder="مثال: طلب المريض الإلغاء قبل السحب" required />
      </div>
    `;
    modalFooter.innerHTML = `
      <button type="button" id="btn-confirm-cancel-ord" class="btn btn-danger btn-sm">تأكيد إلغاء الحجز</button>
      <button type="button" id="btn-close-cancel-ord" class="btn btn-outline btn-sm">تراجع</button>
    `;
    window.app.openModal();
    document.getElementById('btn-close-cancel-ord').onclick = () => window.app.closeModal();
    document.getElementById('btn-confirm-cancel-ord').onclick = async () => {
      const reason = document.getElementById('cancel-ord-reason').value;
      try {
        await window.store.apiFetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
          method: 'POST',
          body: JSON.stringify({ reason })
        });
        await window.store.refreshAll();
        window.app.closeModal();
        window.app.showToast('تم إلغاء الحجز وحفظ السبب في السجلات', 'info');
        this.render();
      } catch (err) {
        window.app.showToast(err.message, 'error');
      }
    };
  },

  showRefundModal(orderId) {
    const order = window.store.getOrder(orderId);
    if (!order) return;
    const modalTitle = document.getElementById('modal-title');
    const modalBody = document.getElementById('modal-body');
    const modalFooter = document.getElementById('modal-footer');
    modalTitle.innerHTML = `إصدار مرتجع / استرداد مالي (${order.id})`;
    modalBody.innerHTML = `
      <div style="margin-bottom:10px;">صافي المدفوع القابل للاسترداد: <strong>${order.netPaid} ج.م</strong></div>
      <div class="form-group">
        <label class="form-label">مبلغ الاسترداد (ج.م) *</label>
        <input type="number" id="refund-ord-amt" class="form-control" value="${order.netPaid}" max="${order.netPaid}" min="1" step="any" />
      </div>
      <div class="form-group">
        <label class="form-label">سبب الاسترداد (إجباري) *</label>
        <input type="text" id="refund-ord-reason" class="form-control" placeholder="مثال: استرداد قيمة فحص ملغي" required />
      </div>
    `;
    modalFooter.innerHTML = `
      <button type="button" id="btn-confirm-refund-ord" class="btn btn-warning btn-sm">تأكيد الاسترداد وطباعة الإيصال</button>
      <button type="button" id="btn-close-refund-ord" class="btn btn-outline btn-sm">إلغاء</button>
    `;
    window.app.openModal();
    document.getElementById('btn-close-refund-ord').onclick = () => window.app.closeModal();
    document.getElementById('btn-confirm-refund-ord').onclick = async () => {
      const amount = parseFloat(document.getElementById('refund-ord-amt').value);
      const reason = document.getElementById('refund-ord-reason').value;
      try {
        const res = await window.store.apiFetch(`/api/orders/${encodeURIComponent(orderId)}/refund`, {
          method: 'POST',
          body: JSON.stringify({ amount, reason })
        });
        await window.store.refreshAll();
        window.app.showToast(`تم استرداد مبلغ ${res.refundAmount} ج.م بنجاح`, 'success');
        modalTitle.innerHTML = `إيصال استرداد مالي (${res.refundId})`;
        modalBody.innerHTML = `
          <div id="receipt-printable-content" style="padding:14px;">
            <h3 style="text-align:center; color:var(--danger);">إيصال استرداد نقدي</h3>
            <p><strong>رقم الإيصال:</strong> ${res.refundId} | <strong>الطلب:</strong> ${order.id}</p>
            <p><strong>المبلغ المسترد:</strong> ${res.refundAmount} ج.م</p>
            <p><strong>السبب:</strong> ${reason}</p>
            <p><strong>الموظف:</strong> ${window.store.getCurrentUser()?.name || '-'} | <strong>التاريخ:</strong> ${new Date().toLocaleString('ar-EG')}</p>
          </div>
        `;
        modalFooter.innerHTML = `
          <button type="button" class="btn btn-primary btn-sm" onclick="window.printDocument('receipt')">طباعة إيصال الاسترداد</button>
          <button type="button" class="btn btn-outline btn-sm" onclick="window.app.closeModal()">إغلاق</button>
        `;
        this.render();
      } catch (err) {
        window.app.showToast(err.message, 'error');
      }
    };
  }
};
