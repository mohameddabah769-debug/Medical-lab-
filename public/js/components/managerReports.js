/**
 * شاشة تقارير الإدارة والتحليلات الدورية وساعات الذروة (للمدير فقط)
 */
window.ManagerReportsComponent = {
  activePeriodTab: 'daily', // 'daily' | 'weekly' | 'monthly' | 'yearly' | 'peak'

  render() {
    const container = document.getElementById('view-manager-reports');
    if (!container) return;

    if (!window.store.hasPermission('view_manager_reports')) {
      container.innerHTML = `<div class="card"><div style="padding:30px;text-align:center;color:var(--danger);">غير مصرح لك بالوصول لتقارير الإدارة.</div></div>`;
      return;
    }

    const lab = window.store.state.labProfile || {};
    const isPeak = this.activePeriodTab === 'peak';
    const periodData = !isPeak ? window.store.getPeriodicAnalytics(this.activePeriodTab) : null;
    const peakData = isPeak ? window.store.getPeakHoursAnalytics() : null;

    container.innerHTML = `
      <div class="card analytics-card" id="analytics-suite-card" style="border:1.5px solid var(--border-color); box-shadow:var(--shadow-md);">
        <div class="analytics-print-header" style="display:none;">
          <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:2.5px solid #0284c7; padding-bottom:10px; margin-bottom:14px;">
            <div style="display:flex; align-items:center; gap:12px;">
              <div style="width:48px; height:48px; border-radius:6px; overflow:hidden; border:1px solid #cbd5e1; background:#fff;">
                <img src="assets/serum-logo.jpg" alt="شعار المعمل" style="width:100%; height:100%; object-fit:cover;" onerror="this.style.display='none';" />
              </div>
              <div>
                <h2 style="margin:0; font-size:1.15rem; color:#0284c7; font-weight:800;">${lab.nameAr || 'المختبر الطبي'}</h2>
                <p style="margin:2px 0 0; font-size:0.75rem; color:#475569;">${lab.address || ''} | هاتف: ${lab.phone || ''}</p>
              </div>
            </div>
            <div style="text-align:left; font-size:0.78rem; color:#1e293b; line-height:1.4;">
              <div style="font-weight:800; color:#0284c7; font-size:0.85rem;">تقارير الإدارة (${isPeak ? 'ساعات الذروة' : periodData.periodLabel})</div>
              <div>تاريخ الطباعة: ${new Date().toLocaleString('ar-EG')}</div>
              <div>المستخرج: ${window.store.getCurrentUser()?.name || '-'}</div>
            </div>
          </div>
        </div>

        <div class="card-header" style="flex-wrap:wrap; gap:12px;">
          <div class="card-title">
            <i data-lucide="bar-chart-3" style="color:var(--primary);"></i>
            <span>تقارير الإدارة الدورية وساعات الذروة</span>
          </div>
          <div class="analytics-period-selector">
            <button class="btn btn-sm ${this.activePeriodTab === 'daily' ? 'btn-primary' : 'btn-outline'} btn-mgr-tab" data-period="daily">اليومي</button>
            <button class="btn btn-sm ${this.activePeriodTab === 'weekly' ? 'btn-primary' : 'btn-outline'} btn-mgr-tab" data-period="weekly">الأسبوعي</button>
            <button class="btn btn-sm ${this.activePeriodTab === 'monthly' ? 'btn-primary' : 'btn-outline'} btn-mgr-tab" data-period="monthly">الشهري</button>
            <button class="btn btn-sm ${this.activePeriodTab === 'yearly' ? 'btn-primary' : 'btn-outline'} btn-mgr-tab" data-period="yearly">السنوي</button>
            <button class="btn btn-sm ${this.activePeriodTab === 'peak' ? 'btn-primary' : 'btn-outline'} btn-mgr-tab" data-period="peak">ساعات الذروة 🔥</button>
            <button id="btn-print-mgr-analytics" class="btn btn-outline btn-sm">
              <i data-lucide="printer"></i>
              <span>طباعة التقرير</span>
            </button>
          </div>
        </div>

        ${!isPeak ? `
          <div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px; flex-wrap:wrap; gap:8px;">
              <h4 style="margin:0; font-weight:800;">${periodData.periodLabel}</h4>
              <span class="badge badge-info">معدل اكتمال الفحوصات: ${periodData.completionRate}%</span>
            </div>

            <div class="analytics-kpi-grid">
              <div class="analytics-card-stat" style="border-right:4px solid var(--primary);">
                <div class="analytics-card-stat-label">إجمالي الزيارات</div>
                <div class="analytics-card-stat-val" style="color:var(--primary);">${periodData.totalOrders} زيارة</div>
              </div>
              <div class="analytics-card-stat" style="border-right:4px solid #10b981;">
                <div class="analytics-card-stat-label">المقبوضات (+)</div>
                <div class="analytics-card-stat-val" style="color:#059669;">${periodData.totalRevenue.toLocaleString()} ج.م</div>
              </div>
              <div class="analytics-card-stat" style="border-right:4px solid #ef4444;">
                <div class="analytics-card-stat-label">المصروفات (-)</div>
                <div class="analytics-card-stat-val" style="color:#dc2626;">${periodData.totalExpenses.toLocaleString()} ج.م</div>
              </div>
              <div class="analytics-card-stat" style="border-right:4px solid #0284c7;">
                <div class="analytics-card-stat-label">صافي الأرباح</div>
                <div class="analytics-card-stat-val" style="color:${periodData.netProfit >= 0 ? '#0284c7' : '#dc2626'};">${periodData.netProfit.toLocaleString()} ج.م</div>
              </div>
              <div class="analytics-card-stat" style="border-right:4px solid #8b5cf6;">
                <div class="analytics-card-stat-label">متوسط الزيارة</div>
                <div class="analytics-card-stat-val" style="color:#7c3aed;">${periodData.avgOrderValue.toLocaleString()} ج.م</div>
              </div>
            </div>

            <div class="table-responsive" style="margin-top:16px;">
              <table class="data-table">
                <thead>
                  <tr><th>الفترة</th><th>عدد الزيارات</th><th>الإيراد المحصل</th></tr>
                </thead>
                <tbody>
                  ${periodData.breakdown.map(b => `
                    <tr>
                      <td><strong>${b.label}</strong></td>
                      <td>${b.count} زيارة</td>
                      <td style="color:#059669; font-weight:700;">${b.revenue.toLocaleString()} ج.م</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        ` : `
          <div>
            <div class="analytics-kpi-grid">
              <div class="analytics-card-stat" style="border-right:4px solid #ea580c;">
                <div class="analytics-card-stat-label">ساعة الذروة القصوى</div>
                <div class="analytics-card-stat-val" style="color:#ea580c;">${peakData.peakHourLabel}</div>
              </div>
              <div class="analytics-card-stat" style="border-right:4px solid #10b981;">
                <div class="analytics-card-stat-label">الفترة الصباحية (8ص - 2م)</div>
                <div class="analytics-card-stat-val" style="color:#059669;">${peakData.morningShiftCount} عينة</div>
              </div>
              <div class="analytics-card-stat" style="border-right:4px solid #8b5cf6;">
                <div class="analytics-card-stat-label">الفترة المسائية (2م - 11م)</div>
                <div class="analytics-card-stat-val" style="color:#7c3aed;">${peakData.eveningShiftCount} عينة</div>
              </div>
            </div>

            <div class="table-responsive" style="margin-top:16px;">
              <table class="data-table">
                <thead>
                  <tr><th>الساعة</th><th>الوقت</th><th>عدد الزيارات</th><th>الإيراد</th><th>مستوى الضغط</th></tr>
                </thead>
                <tbody>
                  ${peakData.hoursData.map(h => `
                    <tr>
                      <td><strong>${h.label}</strong></td>
                      <td><code>${h.fullTime}</code></td>
                      <td>${h.count}</td>
                      <td>${h.revenue.toLocaleString()} ج.م</td>
                      <td><span class="badge ${h.isPeak ? 'badge-danger' : 'badge-info'}">${h.trafficLevel}</span></td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        `}
      </div>
    `;

    if (window.lucide) window.lucide.createIcons();

    container.querySelectorAll('.btn-mgr-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        this.activePeriodTab = btn.getAttribute('data-period');
        this.render();
      });
    });

    document.getElementById('btn-print-mgr-analytics')?.addEventListener('click', () => {
      window.printDocument('analytics');
    });
  }
};
