/**
 * شاشة مخزون المستلزمات والكواشف (Reagent Inventory Component)
 */
window.ReagentsComponent = {
  render() {
    const container = document.getElementById('view-reagents');
    if (!container) return;

    const reagents = window.store.state.reagents || [];
    const tests = window.store.state.tests || [];
    const canManage = window.store.hasPermission('manage_reagents');
    const now = new Date();
    const in30Days = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    const lowStock = reagents.filter(r => Number(r.quantity) <= Number(r.reorder_level));
    const expiringSoon = reagents.filter(r => r.expiry_date && new Date(r.expiry_date) <= in30Days);

    container.innerHTML = `
      ${(lowStock.length > 0 || expiringSoon.length > 0) ? `
        <div class="card" style="margin-bottom:18px; border:1px solid var(--danger); background:var(--danger-light); color:var(--danger-text);">
          <div style="font-weight:800; margin-bottom:6px;">⚠ تنبيهات المخزون والصلاحية</div>
          ${lowStock.length > 0 ? `<div style="font-size:0.86rem;">• كواشف وصلت لحد إعادة الطلب (${lowStock.length}): <strong>${lowStock.map(r => `${r.name} (${r.quantity} ${r.unit})`).join('، ')}</strong></div>` : ''}
          ${expiringSoon.length > 0 ? `<div style="font-size:0.86rem;">• كواشف تنتهي صلاحيتها خلال 30 يوماً (${expiringSoon.length}): <strong>${expiringSoon.map(r => `${r.name} (${r.expiry_date})`).join('، ')}</strong></div>` : ''}
        </div>
      ` : ''}

      <div class="card">
        <div class="card-header">
          <div class="card-title">
            <i data-lucide="package" style="color:var(--primary);"></i>
            <span>مخزون الكواشف والمستلزمات (${reagents.length})</span>
          </div>
          ${canManage ? `
            <button id="btn-add-reagent" class="btn btn-primary btn-sm">
              <i data-lucide="plus"></i>
              <span>إضافة كاشف / مستلزم</span>
            </button>
          ` : ''}
        </div>

        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th>اسم الكاشف / المستلزم</th>
                <th>الكمية الحالية</th>
                <th>حد الطلب</th>
                <th>تاريخ الصلاحية</th>
                <th>التحليل المرتبط</th>
                <th>الاستهلاك / فحص</th>
                <th>المورد</th>
                ${canManage ? '<th style="text-align:center;">إجراءات</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${reagents.length === 0 ? `<tr><td colspan="${canManage ? 8 : 7}" style="text-align:center; padding:24px; color:var(--text-muted);">لا توجد مستلزمات مسجلة بعد.</td></tr>` : reagents.map(r => {
                const isLow = Number(r.quantity) <= Number(r.reorder_level);
                const isExp = r.expiry_date && new Date(r.expiry_date) <= in30Days;
                const linkedTest = tests.find(t => t.id === r.linked_test_id);
                return `
                  <tr>
                    <td><strong>${r.name}</strong></td>
                    <td>
                      <span class="badge ${isLow ? 'badge-danger' : 'badge-success'}" dir="ltr">${r.quantity} ${r.unit}</span>
                    </td>
                    <td dir="ltr">${r.reorder_level}</td>
                    <td>
                      <span class="${isExp ? 'badge badge-danger' : ''}" dir="ltr">${r.expiry_date || '-'}</span>
                    </td>
                    <td>${linkedTest ? `${linkedTest.nameAr} (${linkedTest.code})` : '<span style="color:var(--text-muted);">غير مرتبط</span>'}</td>
                    <td dir="ltr">${r.consume_per_test || 1}</td>
                    <td>${r.supplier || '-'}</td>
                    ${canManage ? `
                      <td style="text-align:center;">
                        <div style="display:inline-flex; gap:6px;">
                          <button class="btn btn-outline btn-xs btn-edit-reagent" data-id="${r.id}">تعديل</button>
                          <button class="btn btn-outline btn-xs btn-del-reagent" data-id="${r.id}" style="color:var(--danger);">حذف</button>
                        </div>
                      </td>
                    ` : ''}
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    if (window.lucide) window.lucide.createIcons();

    document.getElementById('btn-add-reagent')?.addEventListener('click', () => this.openReagentModal(null));
    container.querySelectorAll('.btn-edit-reagent').forEach(btn => {
      btn.addEventListener('click', () => {
        const reg = reagents.find(x => x.id === btn.getAttribute('data-id'));
        if (reg) this.openReagentModal(reg);
      });
    });
    container.querySelectorAll('.btn-del-reagent').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('هل تريد حذف هذا المستلزم نهائياً؟')) return;
        try {
          await window.store.apiFetch(`/api/reagents/${encodeURIComponent(btn.getAttribute('data-id'))}`, { method: 'DELETE' });
          await window.store.refreshAll();
          window.app.showToast('تم حذف المستلزم', 'info');
          this.render();
        } catch (err) { window.app.showToast(err.message, 'error'); }
      });
    });
  },

  openReagentModal(reg) {
    const tests = window.store.state.tests || [];
    document.getElementById('modal-title').innerHTML = reg ? 'تعديل مستلزم مخبري' : 'إضافة مستلزم / كاشف جديد';
    document.getElementById('modal-body').innerHTML = `
      <form id="reagent-form" style="display:grid; gap:12px;">
        <div class="form-group">
          <label class="form-label">اسم الكاشف / المستلزم *</label>
          <input type="text" id="reg-name" class="form-control" value="${reg ? reg.name : ''}" required />
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px;">
          <div class="form-group">
            <label class="form-label">الكمية *</label>
            <input type="number" step="any" id="reg-qty" class="form-control" value="${reg ? reg.quantity : 50}" required />
          </div>
          <div class="form-group">
            <label class="form-label">الوحدة</label>
            <input type="text" id="reg-unit" class="form-control" value="${reg ? reg.unit : 'test'}" />
          </div>
          <div class="form-group">
            <label class="form-label">حد إعادة الطلب</label>
            <input type="number" step="any" id="reg-reorder" class="form-control" value="${reg ? reg.reorder_level : 10}" />
          </div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div class="form-group">
            <label class="form-label">تاريخ الصلاحية</label>
            <input type="date" id="reg-expiry" class="form-control" value="${reg && reg.expiry_date ? reg.expiry_date : ''}" />
          </div>
          <div class="form-group">
            <label class="form-label">المورد</label>
            <input type="text" id="reg-supplier" class="form-control" value="${reg ? (reg.supplier || '') : ''}" />
          </div>
        </div>
        <div style="display:grid; grid-template-columns:2fr 1fr; gap:10px;">
          <div class="form-group">
            <label class="form-label">ربط بتحليل (للخصم التلقائي)</label>
            <select id="reg-linked-test" class="form-control">
              <option value="">-- بدون ربط --</option>
              ${tests.map(t => `<option value="${t.id}" ${reg && reg.linked_test_id === t.id ? 'selected' : ''}>${t.nameAr} (${t.code})</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">الاستهلاك لكل فحص</label>
            <input type="number" step="any" id="reg-consume" class="form-control" value="${reg ? (reg.consume_per_test || 1) : 1}" />
          </div>
        </div>
      </form>
    `;
    document.getElementById('modal-footer').innerHTML = `
      <button type="button" id="btn-save-reagent" class="btn btn-primary btn-sm">حفظ</button>
      <button type="button" class="btn btn-outline btn-sm" onclick="window.app.closeModal()">إلغاء</button>
    `;
    window.app.openModal();

    document.getElementById('btn-save-reagent').onclick = async () => {
      const payload = {
        name: document.getElementById('reg-name').value.trim(),
        quantity: Number(document.getElementById('reg-qty').value),
        unit: document.getElementById('reg-unit').value.trim() || 'test',
        reorderLevel: Number(document.getElementById('reg-reorder').value),
        expiryDate: document.getElementById('reg-expiry').value || null,
        supplier: document.getElementById('reg-supplier').value.trim(),
        linkedTestId: document.getElementById('reg-linked-test').value || null,
        consumePerTest: Number(document.getElementById('reg-consume').value) || 1
      };
      try {
        if (reg) {
          await window.store.apiFetch(`/api/reagents/${encodeURIComponent(reg.id)}`, { method: 'PUT', body: JSON.stringify(payload) });
        } else {
          await window.store.apiFetch('/api/reagents', { method: 'POST', body: JSON.stringify(payload) });
        }
        await window.store.refreshAll();
        window.app.closeModal();
        window.app.showToast('تم حفظ بيانات المستلزم بنجاح', 'success');
        this.render();
      } catch (err) { window.app.showToast(err.message, 'error'); }
    };
  }
};
