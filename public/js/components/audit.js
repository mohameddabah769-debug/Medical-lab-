/**
 * شاشة سجل التدقيق والمراقبة (للمدير فقط - غير قابل للتعديل أو الحذف)
 */
window.AuditComponent = {
  filters: {
    userId: 'all',
    actionType: 'all',
    dateFrom: '',
    dateTo: ''
  },

  async render() {
    const container = document.getElementById('view-audit');
    if (!container) return;

    container.innerHTML = `<div class="card"><div style="padding:30px;text-align:center;">جاري تحميل سجل التدقيق...</div></div>`;

    try {
      const qs = new URLSearchParams();
      if (this.filters.userId !== 'all') qs.set('userId', this.filters.userId);
      if (this.filters.actionType !== 'all') qs.set('actionType', this.filters.actionType);
      if (this.filters.dateFrom) qs.set('dateFrom', this.filters.dateFrom);
      if (this.filters.dateTo) qs.set('dateTo', this.filters.dateTo);

      const data = await window.store.apiFetch(`/api/audit?${qs.toString()}`);
      const logs = data.logs || [];
      const users = data.users || [];
      const actionTypes = data.actionTypes || [];

      container.innerHTML = `
        <div class="card">
          <div class="card-header" style="flex-wrap:wrap; gap:10px;">
            <div class="card-title">
              <i data-lucide="history" style="color:var(--primary);"></i>
              <span>سجل التدقيق والمراقبة الشامل (غير قابل للتعديل)</span>
            </div>
            <span class="badge badge-info">${logs.length} سجل</span>
          </div>

          <div style="display:flex; flex-wrap:wrap; gap:10px; margin-bottom:16px; padding:12px; background:var(--bg-tertiary); border-radius:var(--radius-md);">
            <select id="audit-user-filter" class="form-control" style="max-width:200px;">
              <option value="all">كل المستخدمين</option>
              ${users.map(u => `<option value="${u.id}" ${this.filters.userId === u.id ? 'selected' : ''}>${u.name}</option>`).join('')}
            </select>
            <select id="audit-action-filter" class="form-control" style="max-width:220px;">
              <option value="all">كل العمليات</option>
              ${actionTypes.map(a => `<option value="${a}" ${this.filters.actionType === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
            <input type="date" id="audit-date-from" class="form-control" style="max-width:160px;" value="${this.filters.dateFrom}" title="من تاريخ" />
            <input type="date" id="audit-date-to" class="form-control" style="max-width:160px;" value="${this.filters.dateTo}" title="إلى تاريخ" />
            <button id="btn-audit-apply" class="btn btn-primary btn-sm">تطبيق الفلتر</button>
          </div>

          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>التاريخ والوقت</th>
                  <th>المستخدم</th>
                  <th>العملية</th>
                  <th>السجل</th>
                  <th>القيمة السابقة</th>
                  <th>القيمة الجديدة</th>
                  <th>السبب / الملاحظة</th>
                </tr>
              </thead>
              <tbody>
                ${logs.length === 0 ? `<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--text-muted);">لا توجد سجلات مطابقة.</td></tr>` : logs.map(l => `
                  <tr>
                    <td><code>${l.id}</code></td>
                    <td style="font-size:0.8rem;" dir="ltr">${new Date(l.created_at).toLocaleString('ar-EG')}</td>
                    <td><strong>${l.user_name || '-'}</strong></td>
                    <td><span class="badge ${l.action_type.includes('FAIL') || l.action_type.includes('LOCK') || l.action_type.includes('FORBIDDEN') ? 'badge-danger' : 'badge-info'}">${l.action_type}</span></td>
                    <td><code>${l.entity_type}:${l.entity_id}</code></td>
                    <td style="font-size:0.75rem; max-width:180px; overflow:hidden; text-overflow:ellipsis;">${l.old_value ? `<code>${l.old_value}</code>` : '-'}</td>
                    <td style="font-size:0.75rem; max-width:180px; overflow:hidden; text-overflow:ellipsis;">${l.new_value ? `<code>${l.new_value}</code>` : '-'}</td>
                    <td style="font-size:0.8rem;">${l.reason || '-'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;

      if (window.lucide) window.lucide.createIcons();

      document.getElementById('btn-audit-apply')?.addEventListener('click', () => {
        this.filters.userId = document.getElementById('audit-user-filter').value;
        this.filters.actionType = document.getElementById('audit-action-filter').value;
        this.filters.dateFrom = document.getElementById('audit-date-from').value;
        this.filters.dateTo = document.getElementById('audit-date-to').value;
        this.render();
      });
    } catch (err) {
      container.innerHTML = `<div class="card"><div style="padding:24px;color:var(--danger);">${err.message}</div></div>`;
    }
  }
};
