/**
 * شاشة تتبع العينات والأنابيب والباركود (Samples Tracking Component)
 */
window.SamplesComponent = {
  statusFilter: 'all',
  dateFilter: '',

  STATUS_LABELS: {
    awaiting_collection: 'بانتظار السحب',
    collected: 'تم السحب',
    received: 'تم الاستلام في المعمل',
    analyzing: 'قيد التحليل',
    analyzed: 'تم التحليل',
    validated: 'معتمد',
    rejected: 'مرفوضة',
    redraw: 'إعادة سحب'
  },

  render() {
    const container = document.getElementById('view-samples');
    if (!container) return;

    const orders = (window.store.state.orders || []).filter(o => o.status !== 'cancelled');
    const allSamples = [];
    for (const o of orders) {
      const p = window.store.getPatient(o.patientId) || { name: 'غير محدد', id: '-' };
      for (const s of (o.samples || [])) {
        allSamples.push({ ...s, order: o, patient: p });
      }
    }

    const filtered = allSamples.filter(s => {
      if (this.statusFilter !== 'all' && s.status !== this.statusFilter) return false;
      if (this.dateFilter && (!s.order.createdAt || !s.order.createdAt.startsWith(this.dateFilter))) return false;
      return true;
    });

    container.innerHTML = `
      <div class="card">
        <div class="card-header" style="flex-wrap:wrap; gap:10px;">
          <div class="card-title">
            <i data-lucide="test-tubes" style="color:var(--primary);"></i>
            <span>تتبع العينات والباركود (${filtered.length})</span>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button id="btn-home-route-sheet" class="btn btn-outline btn-sm">
              <i data-lucide="map-pin"></i>
              <span>خط سير السحب المنزلي</span>
            </button>
            <button id="btn-daily-worklist" class="btn btn-outline btn-sm">
              <i data-lucide="clipboard-list"></i>
              <span>قائمة العمل اليومية</span>
            </button>
            <input type="text" id="sample-barcode-scan-input" class="form-control" style="max-width:240px;" placeholder="امسح أو اكتب باركود الأنبوبة..." />
            <button id="btn-sample-scan-submit" class="btn btn-primary btn-sm">نقل للمرحلة التالية</button>
          </div>
        </div>

        <div style="display:flex; gap:10px; flex-wrap:wrap; margin-bottom:16px; background:var(--bg-tertiary); padding:10px 14px; border-radius:var(--radius-md);">
          <select id="sample-status-filter" class="form-control" style="max-width:210px;">
            <option value="all">كل الحالات</option>
            ${Object.entries(this.STATUS_LABELS).map(([k, lbl]) => `<option value="${k}" ${this.statusFilter === k ? 'selected' : ''}>${lbl}</option>`).join('')}
          </select>
          <input type="date" id="sample-date-filter" class="form-control" style="max-width:170px;" value="${this.dateFilter}" />
        </div>

        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th>باركود الأنبوبة</th>
                <th>المريض / الطلب</th>
                <th>نوع الأنبوبة</th>
                <th>الحالة الحالية</th>
                <th>السحب / الاستلام</th>
                <th style="text-align:center;">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.length === 0 ? `<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--text-muted);">لا توجد عينات مطابقة.</td></tr>` : filtered.map(s => `
                <tr>
                  <td><code style="font-weight:700; color:var(--primary);">${s.barcode}</code></td>
                  <td><strong>${s.patient.name}</strong><br><small>${s.order.id}</small></td>
                  <td><span class="badge badge-info">${s.tube_type}</span></td>
                  <td>
                    <span class="badge ${s.status === 'rejected' || s.status === 'redraw' ? 'badge-danger' : (s.status === 'validated' || s.status === 'received' ? 'badge-success' : 'badge-warning')}">
                      ${this.STATUS_LABELS[s.status] || s.status}
                    </span>
                    ${s.reject_reason ? `<div style="font-size:0.75rem; color:var(--danger); margin-top:2px;">السبب: ${s.reject_reason}</div>` : ''}
                  </td>
                  <td style="font-size:0.78rem;">
                    ${s.collected_by ? `<div>سحب: ${s.collected_by}</div>` : ''}
                    ${s.received_by ? `<div>استلام: ${s.received_by}</div>` : ''}
                    ${!s.collected_by && !s.received_by ? '-' : ''}
                  </td>
                  <td style="text-align:center;">
                    <div style="display:inline-flex; gap:6px; flex-wrap:wrap; justify-content:center;">
                      ${!['validated', 'rejected', 'redraw'].includes(s.status) ? `<button class="btn btn-primary btn-xs btn-smp-advance" data-id="${s.id}">المرحلة التالية</button>` : ''}
                      ${s.status !== 'rejected' && s.status !== 'validated' ? `<button class="btn btn-outline btn-xs btn-smp-reject" data-id="${s.id}" style="color:var(--danger);">رفض</button>` : ''}
                      ${s.status === 'rejected' ? `<button class="btn btn-outline btn-xs btn-smp-redraw" data-id="${s.id}">إعادة سحب</button>` : ''}
                      <button class="btn btn-outline btn-xs btn-smp-label" data-order="${s.order.id}" data-sample="${s.id}">ملصق</button>
                      <button class="btn btn-outline btn-xs btn-smp-collection-sheet" data-order="${s.order.id}">ورقة سحب</button>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    if (window.lucide) window.lucide.createIcons();

    document.getElementById('sample-status-filter')?.addEventListener('change', (e) => { this.statusFilter = e.target.value; this.render(); });
    document.getElementById('sample-date-filter')?.addEventListener('change', (e) => { this.dateFilter = e.target.value; this.render(); });

    const doScan = async () => {
      const code = document.getElementById('sample-barcode-scan-input')?.value || '';
      try {
        const res = await window.store.apiFetch('/api/samples/scan', { method: 'POST', body: JSON.stringify({ barcode: code }) });
        await window.store.refreshAll();
        window.app.showToast(`تم نقل العينة (${res.sample.barcode}) إلى: ${res.label}`, 'success');
        this.render();
      } catch (err) {
        window.app.showToast(err.message, 'error');
      }
    };
    document.getElementById('btn-sample-scan-submit')?.addEventListener('click', doScan);
    document.getElementById('sample-barcode-scan-input')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doScan(); } });

    container.querySelectorAll('.btn-smp-advance').forEach(btn => btn.addEventListener('click', async () => {
      try {
        const res = await window.store.apiFetch(`/api/samples/${encodeURIComponent(btn.getAttribute('data-id'))}/advance`, { method: 'POST' });
        await window.store.refreshAll();
        window.app.showToast(`تم التحديث إلى: ${res.label}`, 'success');
        this.render();
      } catch (err) { window.app.showToast(err.message, 'error'); }
    }));

    container.querySelectorAll('.btn-smp-reject').forEach(btn => btn.addEventListener('click', async () => {
      const reason = prompt('اكتب سبب رفض العينة (إجباري):');
      if (!reason) return;
      try {
        await window.store.apiFetch(`/api/samples/${encodeURIComponent(btn.getAttribute('data-id'))}/reject`, { method: 'POST', body: JSON.stringify({ reason }) });
        await window.store.refreshAll();
        window.app.showToast('تم تسجيل رفض العينة', 'info');
        this.render();
      } catch (err) { window.app.showToast(err.message, 'error'); }
    }));

    container.querySelectorAll('.btn-smp-redraw').forEach(btn => btn.addEventListener('click', async () => {
      try {
        await window.store.apiFetch(`/api/samples/${encodeURIComponent(btn.getAttribute('data-id'))}/redraw`, { method: 'POST' });
        await window.store.refreshAll();
        window.app.showToast('تم طلب إعادة سحب العينة', 'info');
        this.render();
      } catch (err) { window.app.showToast(err.message, 'error'); }
    }));

    container.querySelectorAll('.btn-smp-label').forEach(btn => btn.addEventListener('click', () => {
      const order = window.store.getOrder(btn.getAttribute('data-order'));
      const smp = allSamples.find(x => x.id === btn.getAttribute('data-sample'));
      if (!order || !smp) return;
      document.getElementById('modal-title').innerHTML = `ملصق أنبوبة العينة (${smp.barcode})`;
      document.getElementById('modal-body').innerHTML = `
        <div id="receipt-printable-content" style="padding:12px; text-align:center; border:1px dashed #64748b;">
          <div style="font-weight:800; font-size:1rem;">${smp.patient.name} (${smp.patient.id})</div>
          <div style="font-size:0.82rem; margin:4px 0;">${smp.tube_type} | ${new Date(order.createdAt).toLocaleDateString('ar-EG')}</div>
          ${window.LabBarcode.renderBarcodeSVG(smp.barcode, 180, 40)}
        </div>
      `;
      document.getElementById('modal-footer').innerHTML = `
        <button class="btn btn-primary btn-sm" onclick="window.printDocument('receipt')">طباعة الملصق</button>
        <button class="btn btn-outline btn-sm" onclick="window.app.closeModal()">إغلاق</button>
      `;
      window.app.openModal();
    }));

    // ورقة سحب العينات لطلب محدد
    container.querySelectorAll('.btn-smp-collection-sheet').forEach(btn => btn.addEventListener('click', () => {
      const order = window.store.getOrder(btn.getAttribute('data-order'));
      if (!order) return;
      const patient = window.store.getPatient(order.patientId) || { name: 'غير محدد', age: '-', gender: 'male', phone: '-' };
      const tests = (order.testsRequested || []).map(tid => window.store.state.tests.find(t => t.id === tid)).filter(Boolean);

      document.getElementById('modal-title').innerHTML = `ورقة سحب العينات (${order.barcode})`;
      document.getElementById('modal-body').innerHTML = `
        <div id="receipt-printable-content" style="padding:16px; background:#fff; color:#0f172a; direction:rtl;">
          ${window.buildPrintHeaderHtml('ورقة سحب العينات (Collection Sheet)')}
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; font-size:0.86rem; background:#f8fafc; padding:10px; border:1px solid #cbd5e1; border-radius:6px; margin-bottom:14px;">
            <div><strong>المريض:</strong> ${patient.name} (${patient.id})</div>
            <div><strong>الطلب / الباركود:</strong> <span dir="ltr">${order.id} / ${order.barcode}</span></div>
            <div><strong>السن / النوع:</strong> ${patient.age} سنة (${patient.gender === 'female' ? 'أنثى' : 'ذكر'})</div>
            <div><strong>الهاتف:</strong> <span dir="ltr">${patient.phone || '-'}</span></div>
          </div>
          <table style="width:100%; border-collapse:collapse; font-size:0.84rem; margin-bottom:16px;">
            <thead>
              <tr style="background:#e2e8f0;">
                <th style="padding:6px; border:1px solid #cbd5e1;">#</th>
                <th style="padding:6px; border:1px solid #cbd5e1;">التحليل المطلوب</th>
                <th style="padding:6px; border:1px solid #cbd5e1;">الأنبوبة المطلوبة</th>
                <th style="padding:6px; border:1px solid #cbd5e1;">باركود الأنبوبة</th>
                <th style="padding:6px; border:1px solid #cbd5e1;">تم السحب</th>
              </tr>
            </thead>
            <tbody>
              ${tests.map((t, idx) => {
                const smp = (order.samples || []).find(s => s.tube_type === t.tube);
                return `
                  <tr>
                    <td style="padding:6px; border:1px solid #cbd5e1; text-align:center;">${idx + 1}</td>
                    <td style="padding:6px; border:1px solid #cbd5e1;">${t.nameAr} (${t.code})</td>
                    <td style="padding:6px; border:1px solid #cbd5e1;">${t.tube || '-'}</td>
                    <td style="padding:6px; border:1px solid #cbd5e1; font-family:monospace;" dir="ltr">${smp ? smp.barcode : order.barcode}</td>
                    <td style="padding:6px; border:1px solid #cbd5e1; text-align:center;">☐</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
          <div style="display:flex; justify-content:space-between; font-size:0.82rem; margin-top:20px; border-top:1px dashed #cbd5e1; padding-top:10px;">
            <div><strong>اسم القائم بالسحب:</strong> ............................</div>
            <div><strong>وقت السحب:</strong> ....... : .......</div>
            <div><strong>التوقيع:</strong> ................</div>
          </div>
        </div>
      `;
      document.getElementById('modal-footer').innerHTML = `
        <button class="btn btn-primary btn-sm" onclick="window.printDocument('receipt')">طباعة ورقة السحب</button>
        <button class="btn btn-outline btn-sm" onclick="window.app.closeModal()">إغلاق</button>
      `;
      window.app.openModal();
    }));

    // قائمة العمل اليومية المجمعة حسب القسم
    document.getElementById('btn-daily-worklist')?.addEventListener('click', () => {
      const pendingOrders = orders.filter(o => o.status !== 'validated' && o.status !== 'cancelled');
      const byDept = {};
      for (const o of pendingOrders) {
        const p = window.store.getPatient(o.patientId) || { name: 'غير محدد' };
        for (const tid of (o.testsRequested || [])) {
          const t = window.store.state.tests.find(x => x.id === tid);
          if (!t) continue;
          const dept = t.category || 'عام';
          if (!byDept[dept]) byDept[dept] = [];
          byDept[dept].push({ barcode: o.barcode, orderId: o.id, patientName: p.name, testName: t.nameAr, code: t.code, tube: t.tube });
        }
      }

      document.getElementById('modal-title').innerHTML = `قائمة العمل اليومية المعلقة (${pendingOrders.length} طلب)`;
      document.getElementById('modal-body').innerHTML = `
        <div id="receipt-printable-content" style="padding:16px; background:#fff; color:#0f172a; direction:rtl;">
          ${window.buildPrintHeaderHtml('قائمة العمل اليومية للأقسام (Daily Worklist)')}
          <div style="font-size:0.82rem; color:#475569; margin-bottom:12px;">تاريخ الطباعة: ${new Date().toLocaleString('ar-EG')} | إجمالي الطلبات قيد التنفيذ: ${pendingOrders.length}</div>
          ${Object.keys(byDept).length === 0 ? '<p style="text-align:center; padding:20px;">لا توجد تحاليل معلقة حالياً.</p>' : Object.entries(byDept).map(([dept, rows]) => `
            <div style="margin-bottom:14px;">
              <div style="background:#0284c7; color:#fff; padding:5px 10px; font-weight:800; font-size:0.88rem; border-radius:4px 4px 0 0;">قسم: ${dept} (${rows.length})</div>
              <table style="width:100%; border-collapse:collapse; font-size:0.8rem;">
                <thead>
                  <tr style="background:#f1f5f9;">
                    <th style="padding:5px; border:1px solid #cbd5e1;">الباركود</th>
                    <th style="padding:5px; border:1px solid #cbd5e1;">المريض</th>
                    <th style="padding:5px; border:1px solid #cbd5e1;">التحليل</th>
                    <th style="padding:5px; border:1px solid #cbd5e1;">الأنبوبة</th>
                    <th style="padding:5px; border:1px solid #cbd5e1;">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  ${rows.map(r => `
                    <tr>
                      <td style="padding:5px; border:1px solid #cbd5e1; font-family:monospace;" dir="ltr">${r.barcode}</td>
                      <td style="padding:5px; border:1px solid #cbd5e1;">${r.patientName}</td>
                      <td style="padding:5px; border:1px solid #cbd5e1;">${r.testName} (${r.code})</td>
                      <td style="padding:5px; border:1px solid #cbd5e1;">${r.tube || '-'}</td>
                      <td style="padding:5px; border:1px solid #cbd5e1; text-align:center;">☐ تم</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `).join('')}
        </div>
      `;
      document.getElementById('modal-footer').innerHTML = `
        <button class="btn btn-primary btn-sm" onclick="window.printDocument('receipt')">طباعة قائمة العمل</button>
        <button class="btn btn-outline btn-sm" onclick="window.app.closeModal()">إغلاق</button>
      `;
      window.app.openModal();
    });

    // جدول وخط سير السحب المنزلي اليومي
    document.getElementById('btn-home-route-sheet')?.addEventListener('click', () => {
      const homeOrders = orders.filter(o => o.homeCollection);
      const statusAr = { assigned: 'تم التعيين', collected: 'تم السحب', delivered: 'وصل للمعمل' };
      document.getElementById('modal-title').innerHTML = `جدول وخط سير السحب المنزلي (${homeOrders.length})`;
      document.getElementById('modal-body').innerHTML = `
        <div id="receipt-printable-content" style="padding:16px; background:#fff; color:#0f172a; direction:rtl;">
          ${window.buildPrintHeaderHtml('خط سير السحب المنزلي (Home Collection Route)')}
          ${homeOrders.length === 0 ? '<p style="text-align:center; padding:20px;">لا توجد طلبات سحب منزلي حالياً.</p>' : `
            <table style="width:100%; border-collapse:collapse; font-size:0.82rem;">
              <thead>
                <tr style="background:#f1f5f9;">
                  <th style="padding:6px; border:1px solid #cbd5e1;">الباركود</th>
                  <th style="padding:6px; border:1px solid #cbd5e1;">المريض والهاتف</th>
                  <th style="padding:6px; border:1px solid #cbd5e1;">المنطقة والعنوان</th>
                  <th style="padding:6px; border:1px solid #cbd5e1;">الموعد</th>
                  <th style="padding:6px; border:1px solid #cbd5e1;">الحالة</th>
                  <th style="padding:6px; border:1px solid #cbd5e1;" class="no-print">تحديث</th>
                </tr>
              </thead>
              <tbody>
                ${homeOrders.map(o => {
                  const p = window.store.getPatient(o.patientId) || { name: '-', phone: '-' };
                  const st = o.homeStatus || 'assigned';
                  const nextSt = st === 'assigned' ? 'collected' : (st === 'collected' ? 'delivered' : null);
                  return `
                    <tr>
                      <td style="padding:6px; border:1px solid #cbd5e1; font-family:monospace;" dir="ltr">${o.barcode}</td>
                      <td style="padding:6px; border:1px solid #cbd5e1;"><strong>${p.name}</strong><br><span dir="ltr">${p.phone || '-'}</span></td>
                      <td style="padding:6px; border:1px solid #cbd5e1;">${o.homeArea ? `<strong>${o.homeArea}</strong> - ` : ''}${o.homeAddress || '-'}</td>
                      <td style="padding:6px; border:1px solid #cbd5e1;">${o.homeTime || '-'}</td>
                      <td style="padding:6px; border:1px solid #cbd5e1;">${statusAr[st] || st}</td>
                      <td style="padding:6px; border:1px solid #cbd5e1;" class="no-print">
                        ${nextSt ? `<button class="btn btn-primary btn-xs btn-home-advance" data-id="${o.id}" data-next="${nextSt}">${statusAr[nextSt]}</button>` : '✓ مكتمل'}
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          `}
        </div>
      `;
      document.getElementById('modal-footer').innerHTML = `
        <button class="btn btn-primary btn-sm" onclick="window.printDocument('receipt')">طباعة خط السير</button>
        <button class="btn btn-outline btn-sm" onclick="window.app.closeModal()">إغلاق</button>
      `;
      window.app.openModal();

      document.querySelectorAll('.btn-home-advance').forEach(b => {
        b.addEventListener('click', async () => {
          try {
            await window.store.apiFetch(`/api/orders/${encodeURIComponent(b.getAttribute('data-id'))}/home-status`, {
              method: 'POST',
              body: JSON.stringify({ homeStatus: b.getAttribute('data-next') })
            });
            await window.store.refreshAll();
            window.app.showToast('تم تحديث حالة السحب المنزلي', 'success');
            document.getElementById('btn-home-route-sheet')?.click();
          } catch (err) { window.app.showToast(err.message, 'error'); }
        });
      });
    });
  }
};
