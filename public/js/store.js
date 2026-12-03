/**
 * نظام إدارة المختبرات الطبية - LabCore Pro
 * مخزن الحالة المتصل بالخادم (Server-Backed Store)
 * لا يُخزّن أي بيانات طبية أو مالية في localStorage — فقط رمز الجلسة (Session Token).
 */

const SESSION_TOKEN_KEY = 'LABCORE_SESSION_TOKEN';

class LabStore {
  constructor() {
    this.listeners = [];
    this.inactivityTimer = null;
    this.state = {
      theme: localStorage.getItem('LABCORE_THEME') || 'dark',
      currentView: 'dashboard',
      activeOrderId: null,
      token: localStorage.getItem(SESSION_TOKEN_KEY) || null,
      user: null,
      role: null,
      permissions: [],
      inactivityTimeoutMinutes: 30,
      labProfile: {},
      settings: {},
      tests: [],
      packages: [],
      contracts: [],
      doctors: [],
      patients: [],
      orders: [],
      expenses: [],
      roles: [],
      staff: [],
      reagents: [],
      dayCloses: []
    };
  }

  subscribe(listener) {
    if (typeof listener === 'function') this.listeners.push(listener);
    return () => { this.listeners = this.listeners.filter(l => l !== listener); };
  }

  notify() {
    this.listeners.forEach(fn => fn(this.state));
  }

  async apiFetch(url, options = {}) {
    const headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
    if (this.state.token) {
      headers['Authorization'] = `Bearer ${this.state.token}`;
    }

    const res = await fetch(url, {
      ...options,
      headers
    });

    if (res.status === 401 && !url.includes('/api/auth/login')) {
      this.clearSession();
      if (window.app) {
        window.app.showLogin();
        window.app.showToast('انتهت جلسة العمل، يرجى تسجيل الدخول مجدداً', 'error');
      }
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'انتهت جلسة العمل');
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `خطأ من الخادم (${res.status})`);
    }
    return data;
  }

  isAuthenticated() {
    return Boolean(this.state.token && this.state.user);
  }

  clearSession() {
    this.state.token = null;
    this.state.user = null;
    this.state.role = null;
    this.state.permissions = [];
    localStorage.removeItem(SESSION_TOKEN_KEY);
    if (this.inactivityTimer) clearTimeout(this.inactivityTimer);
  }

  resetInactivityTimer() {
    if (this.inactivityTimer) clearTimeout(this.inactivityTimer);
    if (!this.isAuthenticated()) return;
    const mins = Number(this.state.inactivityTimeoutMinutes) || 30;
    this.inactivityTimer = setTimeout(() => {
      if (this.isAuthenticated()) {
        this.logout();
        if (window.app) {
          window.app.showLogin();
          window.app.showToast(`تم تسجيل الخروج تلقائياً لعدم النشاط لمدة ${mins} دقيقة`, 'info');
        }
      }
    }, mins * 60 * 1000);
  }

  startActivityTracking() {
    const bump = () => this.resetInactivityTimer();
    ['click', 'keydown', 'mousemove', 'touchstart'].forEach(evt => {
      window.addEventListener(evt, bump, { passive: true });
    });
  }

  async initSession() {
    if (!this.state.token) return false;
    try {
      const me = await this.apiFetch('/api/auth/me');
      this.state.user = me.user;
      this.state.role = me.role;
      this.state.permissions = me.permissions || [];
      this.state.inactivityTimeoutMinutes = me.inactivityTimeoutMinutes || 30;
      this.state.mustChangePassword = me.user && me.user.must_change_password === 1;
      if (!this.state.mustChangePassword) {
        await this.refreshAll();
      }
      this.resetInactivityTimer();
      return true;
    } catch {
      this.clearSession();
      return false;
    }
  }

  async authenticate(username, password) {
    try {
      const data = await this.apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });
      this.state.token = data.token;
      this.state.user = data.user;
      this.state.role = data.role;
      this.state.permissions = data.permissions || [];
      this.state.inactivityTimeoutMinutes = data.inactivityTimeoutMinutes || 30;
      this.state.mustChangePassword = data.mustChangePassword === true;
      localStorage.setItem(SESSION_TOKEN_KEY, data.token);
      if (!this.state.mustChangePassword) {
        await this.refreshAll();
        this.resetInactivityTimer();
      }
      return { success: true, user: data.user, role: data.role, mustChangePassword: this.state.mustChangePassword };
    } catch (err) {
      return { success: false, message: err.message };
    }
  }

  async logout() {
    try {
      if (this.state.token) {
        await this.apiFetch('/api/auth/logout', { method: 'POST' });
      }
    } catch {}
    this.clearSession();
  }

  async refreshAll() {
    if (!this.state.token) return;
    const data = await this.apiFetch('/api/bootstrap');
    this.state.labProfile = data.labProfile || {};
    this.state.settings = data.settings || {};
    this.state.inactivityTimeoutMinutes = data.settings?.inactivityTimeoutMinutes || 30;
    this.state.tests = data.tests || [];
    this.state.packages = data.packages || [];
    this.state.contracts = data.contracts || [];
    this.state.doctors = data.doctors || [];
    this.state.patients = data.patients || [];
    this.state.orders = data.orders || [];
    this.state.expenses = data.expenses || [];
    this.state.roles = data.roles || [];
    this.state.staff = data.staff || [];
    this.state.reagents = data.reagents || [];
    this.state.dayCloses = data.dayCloses || [];
    this.notify();
  }

  setTheme(theme) {
    this.state.theme = theme;
    localStorage.setItem('LABCORE_THEME', theme);
    document.documentElement.setAttribute('data-theme', theme);
  }

  setView(viewName, activeOrderId = null) {
    this.state.currentView = viewName;
    if (activeOrderId !== undefined && activeOrderId !== null) {
      this.state.activeOrderId = activeOrderId;
    }
    this.notify();
    if (window.app) window.app.navigateTo(viewName);
  }

  getCurrentUser() {
    return this.state.user;
  }

  getCurrentRole() {
    return this.state.role;
  }

  hasPermission(key) {
    if (key === 'verify') return Boolean(this.state.user);
    const perms = this.state.permissions || [];
    const viewMap = {
      'dashboard': 'view_dashboard',
      'reception': 'view_reception',
      'patients': 'view_patients',
      'samples': 'view_samples',
      'catalog': 'view_catalog',
      'results': 'view_results',
      'medical-report': 'view_medical_report',
      'finance': 'view_finance',
      'manager-reports': 'view_manager_reports',
      'settings': 'view_settings',
      'staff': 'view_staff',
      'audit': 'view_audit',
      'reagents': 'view_reagents',
      'qc': 'view_qc',
      'validate_results': 'approve_results'
    };
    const mapped = viewMap[key] || key;
    return perms.includes(mapped) || perms.includes(key);
  }

  getPatient(id) {
    return this.state.patients.find(p => p.id === id);
  }

  findPatientByPhone(phone) {
    if (!phone) return null;
    const clean = phone.replace(/[^0-9]/g, '');
    if (clean.length < 8) return null;
    return this.state.patients.find(p => {
      const pClean = (p.phone || '').replace(/[^0-9]/g, '');
      return pClean === clean || (clean.length >= 9 && pClean.endsWith(clean.slice(-9)));
    });
  }

  getOrder(id) {
    return this.state.orders.find(o => o.id === id);
  }

  async addPatient(patientData) {
    const res = await this.apiFetch('/api/patients', {
      method: 'POST',
      body: JSON.stringify(patientData)
    });
    await this.refreshAll();
    return res.patient;
  }

  async updatePatient(id, patientData) {
    const res = await this.apiFetch(`/api/patients/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patientData)
    });
    await this.refreshAll();
    return res.patient;
  }

  async createOrder(orderPayload) {
    const res = await this.apiFetch('/api/orders', {
      method: 'POST',
      body: JSON.stringify(orderPayload)
    });
    await this.refreshAll();
    return res.order;
  }

  async collectRemainingPayment(orderId, amount, method = 'cash') {
    const res = await this.apiFetch(`/api/orders/${encodeURIComponent(orderId)}/pay`, {
      method: 'POST',
      body: JSON.stringify({ amount, method })
    });
    await this.refreshAll();
    return res;
  }

  async updateOrderResults(orderId, results, doctorNotes = '', resultMeta = {}, reason = '') {
    const res = await this.apiFetch(`/api/orders/${encodeURIComponent(orderId)}/results`, {
      method: 'POST',
      body: JSON.stringify({ results, doctorNotes, resultMeta, reason })
    });
    await this.refreshAll();
    return res.order;
  }

  async validateOrder(orderId) {
    const res = await this.apiFetch(`/api/orders/${encodeURIComponent(orderId)}/approve`, {
      method: 'POST'
    });
    await this.refreshAll();
    return res.order;
  }

  async unapproveOrder(orderId, reason) {
    const res = await this.apiFetch(`/api/orders/${encodeURIComponent(orderId)}/unapprove`, {
      method: 'POST',
      body: JSON.stringify({ reason })
    });
    await this.refreshAll();
    return res.order;
  }

  async addExpense(expenseData) {
    const res = await this.apiFetch('/api/finance/expenses', {
      method: 'POST',
      body: JSON.stringify(expenseData)
    });
    await this.refreshAll();
    return res.expense;
  }

  async addContract(contractData) {
    const res = await this.apiFetch('/api/finance/contracts', {
      method: 'POST',
      body: JSON.stringify(contractData)
    });
    await this.refreshAll();
    return res;
  }

  async addTest(testData) {
    const res = await this.apiFetch('/api/catalog/tests', {
      method: 'POST',
      body: JSON.stringify(testData)
    });
    await this.refreshAll();
    return res;
  }

  async updateTest(id, testData) {
    const res = await this.apiFetch(`/api/catalog/tests/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(testData)
    });
    await this.refreshAll();
    return res;
  }

  async deleteTest(id) {
    const res = await this.apiFetch(`/api/catalog/tests/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    await this.refreshAll();
    return res;
  }

  async restoreTest(id) {
    const res = await this.apiFetch(`/api/catalog/tests/${encodeURIComponent(id)}/restore`, {
      method: 'POST'
    });
    await this.refreshAll();
    return res;
  }

  async importCatalogCsv(csvText) {
    const res = await this.apiFetch('/api/catalog/import', {
      method: 'POST',
      body: JSON.stringify({ csv: csvText })
    });
    await this.refreshAll();
    return res;
  }

  async addPackage(pkgData) {
    const res = await this.apiFetch('/api/catalog/packages', {
      method: 'POST',
      body: JSON.stringify(pkgData)
    });
    await this.refreshAll();
    return res;
  }

  async updatePackage(id, pkgData) {
    const res = await this.apiFetch(`/api/catalog/packages/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(pkgData)
    });
    await this.refreshAll();
    return res;
  }

  async deletePackage(id) {
    const res = await this.apiFetch(`/api/catalog/packages/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    await this.refreshAll();
    return res;
  }

  async updateSettings(payload) {
    const res = await this.apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    await this.refreshAll();
    return res;
  }

  async createStaff(payload) {
    const res = await this.apiFetch('/api/staff', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    await this.refreshAll();
    return res;
  }

  async updateStaff(id, payload) {
    const res = await this.apiFetch(`/api/staff/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    await this.refreshAll();
    return res;
  }

  async payOrderRemaining(orderId, amount, method = 'cash') {
    return await this.collectRemainingPayment(orderId, amount, method);
  }

  async unvalidateOrder(orderId, reason) {
    return await this.unapproveOrder(orderId, reason);
  }

  async addStaff(payload) {
    return await this.createStaff(payload);
  }

  async updateStaffPermissions(staffId, permissionsArray) {
    return await this.updateStaff(staffId, { customPermissions: permissionsArray });
  }

  async toggleStaffStatus(staffId) {
    const member = (this.state.staff || []).find(s => s.id === staffId);
    if (!member) throw new Error('الموظف غير موجود');
    const nextStatus = member.status === 'active' ? 'disabled' : 'active';
    return await this.updateStaff(staffId, { status: nextStatus });
  }

  getUserPermissions(userId) {
    const user = (this.state.staff || []).find(s => s.id === userId);
    if (!user) return [];
    if (Array.isArray(user.customPermissions)) return [...user.customPermissions];
    const role = (this.state.roles || []).find(r => r.id === user.role);
    return role && role.permissions ? [...role.permissions] : [];
  }

  async resetStaffPassword(id, newPassword) {
    return await this.apiFetch(`/api/staff/${encodeURIComponent(id)}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ newPassword })
    });
  }

  getKPIs() {
    const todayStr = new Date().toISOString().split('T')[0];
    const activeOrders = (this.state.orders || []).filter(o => o.status !== 'cancelled');
    const todayOrders = activeOrders.filter(o => o.createdAt && o.createdAt.startsWith(todayStr));
    const pendingTests = activeOrders.filter(o => o.status === 'pending').length;
    const readyTests = activeOrders.filter(o => o.status === 'validated').length;
    const todayRevenue = todayOrders.reduce((sum, o) => sum + (Number(o.netPaid ?? o.paidAmount) || 0), 0);
    const totalRemaining = activeOrders.reduce((sum, o) => sum + (Number(o.remainingAmount) || 0), 0);
    const todayExpenses = (this.state.expenses || []).filter(e => e.date === todayStr).reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

    return {
      todayPatientsCount: todayOrders.length,
      pendingTests,
      readyTests,
      todayRevenue,
      totalRemaining,
      todayExpenses,
      netDailyIncome: todayRevenue - todayExpenses,
      allOrdersCount: activeOrders.length
    };
  }

  getAuditTransactions(filters = {}) {
    const list = [];
    (this.state.orders || []).forEach(order => {
      if (order.status === 'cancelled') return;
      const patient = this.getPatient(order.patientId) || { name: 'مريض غير محدد' };
      const payments = order.payments || [];
      payments.forEach(pmt => {
        const isRefund = pmt.type === 'refund';
        list.push({
          id: `TX-${pmt.id}`,
          refId: order.id,
          barcode: order.barcode,
          type: isRefund ? 'refund' : (pmt.reason && pmt.reason.includes('متبقي') ? 'debt_collection' : 'order_receipt'),
          typeLabel: isRefund ? 'إيصال استرداد' : (pmt.reason || 'سند قبض'),
          direction: isRefund ? 'out' : 'in',
          amount: Number(pmt.amount) || 0,
          party: patient.name,
          details: `${pmt.reason || 'دفعة مالية'} - عينة ${order.barcode}`,
          paymentMethod: pmt.method || order.paymentMethod || 'cash',
          date: pmt.created_at || order.createdAt,
          audited: true,
          by: pmt.created_by || 'النظام'
        });
      });
    });

    (this.state.expenses || []).forEach(exp => {
      const expDate = exp.date && exp.date.includes('T') ? exp.date : `${exp.date || new Date().toISOString().split('T')[0]}T10:00:00.000Z`;
      list.push({
        id: `TX-EXP-${exp.id}`,
        refId: exp.id,
        barcode: exp.id,
        type: 'expense',
        typeLabel: 'سند صرف مصروفات',
        direction: 'out',
        amount: Number(exp.amount) || 0,
        party: exp.category || 'مصروفات معملية',
        details: `${exp.title}${exp.notes ? ' - ' + exp.notes : ''}`,
        paymentMethod: 'cash',
        date: expDate,
        audited: true,
        by: exp.created_by || 'مسؤول الخزينة'
      });
    });

    list.sort((a, b) => new Date(b.date) - new Date(a.date));

    let filtered = list;
    if (filters.dateRange && filters.dateRange !== 'all') {
      const now = new Date();
      const todayStr = now.toISOString().split('T')[0];
      if (filters.dateRange === 'today') {
        filtered = filtered.filter(item => item.date.startsWith(todayStr));
      } else if (filters.dateRange === 'yesterday') {
        const y = new Date(now);
        y.setDate(y.getDate() - 1);
        const yStr = y.toISOString().split('T')[0];
        filtered = filtered.filter(item => item.date.startsWith(yStr));
      } else if (filters.dateRange === 'week') {
        const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        filtered = filtered.filter(item => new Date(item.date) >= weekAgo);
      } else if (filters.dateRange === 'month') {
        const monthPrefix = todayStr.slice(0, 7);
        filtered = filtered.filter(item => item.date.startsWith(monthPrefix));
      }
    }
    if (filters.dateFrom) {
      filtered = filtered.filter(item => item.date.slice(0, 10) >= filters.dateFrom);
    }
    if (filters.dateTo) {
      filtered = filtered.filter(item => item.date.slice(0, 10) <= filters.dateTo);
    }
    if (filters.type && filters.type !== 'all') {
      filtered = filtered.filter(item => item.type === filters.type);
    }
    if (filters.method && filters.method !== 'all') {
      filtered = filtered.filter(item => item.paymentMethod === filters.method);
    }
    if (filters.search && filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      filtered = filtered.filter(item =>
        (item.party && item.party.toLowerCase().includes(q)) ||
        (item.details && item.details.toLowerCase().includes(q)) ||
        (item.barcode && item.barcode.toLowerCase().includes(q)) ||
        (item.id && item.id.toLowerCase().includes(q))
      );
    }

    const totalInflow = filtered.filter(t => t.direction === 'in').reduce((sum, t) => sum + t.amount, 0);
    const totalOutflow = filtered.filter(t => t.direction === 'out').reduce((sum, t) => sum + t.amount, 0);
    return {
      transactions: filtered,
      totalCount: filtered.length,
      totalInflow,
      totalOutflow,
      netCash: totalInflow - totalOutflow
    };
  }

  getPeriodicAnalytics(period = 'daily') {
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];
    const orders = (this.state.orders || []).filter(o => o.status !== 'cancelled');
    const expenses = this.state.expenses || [];

    let filteredOrders = [];
    let filteredExpenses = [];
    let periodLabel = '';
    let breakdown = [];

    if (period === 'daily') {
      periodLabel = `تقرير اليوم (${todayStr})`;
      filteredOrders = orders.filter(o => o.createdAt && o.createdAt.startsWith(todayStr));
      filteredExpenses = expenses.filter(e => e.date && e.date.startsWith(todayStr));
      if (filteredOrders.length === 0) periodLabel = `لا توجد زيارات اليوم (${todayStr})`;

      const morning = filteredOrders.filter(o => { const h = new Date(o.createdAt).getHours(); return h >= 8 && h < 13; });
      const afternoon = filteredOrders.filter(o => { const h = new Date(o.createdAt).getHours(); return h >= 13 && h < 17; });
      const evening = filteredOrders.filter(o => { const h = new Date(o.createdAt).getHours(); return h >= 17; });

      breakdown = [
        { label: 'الفترة الصباحية (8 ص - 1 م)', count: morning.length, revenue: morning.reduce((s, o) => s + (Number(o.netPaid ?? o.paidAmount) || 0), 0) },
        { label: 'فترة الظهيرة (1 م - 5 م)', count: afternoon.length, revenue: afternoon.reduce((s, o) => s + (Number(o.netPaid ?? o.paidAmount) || 0), 0) },
        { label: 'الفترة المسائية (5 م - 11 م)', count: evening.length, revenue: evening.reduce((s, o) => s + (Number(o.netPaid ?? o.paidAmount) || 0), 0) }
      ];
    } else if (period === 'weekly') {
      periodLabel = 'التقرير الأسبوعي (آخر 7 أيام)';
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      filteredOrders = orders.filter(o => new Date(o.createdAt) >= weekAgo);
      filteredExpenses = expenses.filter(e => new Date(e.date) >= weekAgo);
      const daysArabic = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
        const dStr = d.toISOString().split('T')[0];
        const dayOrders = orders.filter(o => o.createdAt && o.createdAt.startsWith(dStr));
        breakdown.push({
          label: `${daysArabic[d.getDay()]} (${d.getDate()}/${d.getMonth() + 1})`,
          count: dayOrders.length,
          revenue: dayOrders.reduce((s, o) => s + (Number(o.netPaid ?? o.paidAmount) || 0), 0)
        });
      }
    } else if (period === 'monthly') {
      const monthPrefix = todayStr.slice(0, 7);
      periodLabel = `التقرير الشهري (${monthPrefix})`;
      filteredOrders = orders.filter(o => o.createdAt && o.createdAt.startsWith(monthPrefix));
      filteredExpenses = expenses.filter(e => e.date && e.date.startsWith(monthPrefix));
      for (let w = 1; w <= 4; w++) {
        const startDay = (w - 1) * 7 + 1;
        const endDay = w * 7;
        const wOrders = filteredOrders.filter(o => {
          const day = new Date(o.createdAt).getDate();
          return day >= startDay && (w === 4 ? day <= 31 : day <= endDay);
        });
        breakdown.push({
          label: `الأسبوع ${w} (${startDay}-${Math.min(endDay, 31)})`,
          count: wOrders.length,
          revenue: wOrders.reduce((s, o) => s + (Number(o.netPaid ?? o.paidAmount) || 0), 0)
        });
      }
    } else if (period === 'yearly') {
      const yearPrefix = todayStr.slice(0, 4);
      periodLabel = `التقرير السنوي لعام (${yearPrefix})`;
      filteredOrders = orders.filter(o => o.createdAt && o.createdAt.startsWith(yearPrefix));
      filteredExpenses = expenses.filter(e => e.date && e.date.startsWith(yearPrefix));
      const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
      months.forEach((mName, mIdx) => {
        const mKey = `${yearPrefix}-${String(mIdx + 1).padStart(2, '0')}`;
        const mOrders = filteredOrders.filter(o => o.createdAt && o.createdAt.startsWith(mKey));
        breakdown.push({
          label: mName,
          count: mOrders.length,
          revenue: mOrders.reduce((s, o) => s + (Number(o.netPaid ?? o.paidAmount) || 0), 0)
        });
      });
    }

    const totalOrders = filteredOrders.length;
    const totalRevenue = filteredOrders.reduce((sum, o) => sum + (Number(o.netPaid ?? o.paidAmount) || 0), 0);
    const totalInvoiced = filteredOrders.reduce((sum, o) => sum + (Number(o.netAmount) || 0), 0);
    const totalRemaining = filteredOrders.reduce((sum, o) => sum + (Number(o.remainingAmount) || 0), 0);
    const totalExpenses = filteredExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    const netProfit = totalRevenue - totalExpenses;
    const avgOrderValue = totalOrders > 0 ? Math.round(totalInvoiced / totalOrders) : 0;
    const completedCount = filteredOrders.filter(o => o.status === 'validated').length;

    const testCounts = {};
    filteredOrders.forEach(o => {
      (o.testsRequested || []).forEach(tId => {
        testCounts[tId] = (testCounts[tId] || 0) + 1;
      });
    });
    const topTests = Object.entries(testCounts)
      .map(([id, count]) => {
        const t = this.state.tests.find(item => item.id === id) || { code: id, nameAr: id, price: 0 };
        return { ...t, count, totalVal: count * (t.price || 0) };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    return {
      period,
      periodLabel,
      totalOrders,
      totalRevenue,
      totalInvoiced,
      totalRemaining,
      totalExpenses,
      netProfit,
      avgOrderValue,
      completedCount,
      completionRate: totalOrders > 0 ? Math.round((completedCount / totalOrders) * 100) : 0,
      breakdown,
      topTests
    };
  }

  getPeakHoursAnalytics() {
    const orders = (this.state.orders || []).filter(o => o.status !== 'cancelled');
    const hoursData = [];
    for (let h = 8; h <= 23; h++) {
      hoursData.push({
        hour: h,
        label: (h > 12 ? (h - 12) + ' م' : (h === 12 ? '12 م' : h + ' ص')),
        fullTime: `${String(h).padStart(2, '0')}:00`,
        count: 0,
        revenue: 0
      });
    }

    orders.forEach(order => {
      if (order.createdAt) {
        const h = new Date(order.createdAt).getHours();
        const slot = hoursData.find(item => item.hour === h);
        if (slot) {
          slot.count++;
          slot.revenue += (Number(order.netPaid ?? order.paidAmount) || 0);
        }
      }
    });

    let maxHour = hoursData[0];
    hoursData.forEach(item => { if (item.count > maxHour.count) maxHour = item; });

    const totalOrders = orders.length || 1;
    const maxCount = Math.max(...hoursData.map(h => h.count), 1);

    hoursData.forEach(item => {
      item.percentage = Math.round((item.count / totalOrders) * 100);
      item.barHeight = Math.max(12, Math.round((item.count / maxCount) * 100));
      item.isPeak = item.hour === maxHour.hour && maxHour.count > 0;
      if (item.count >= 3) item.trafficLevel = 'ذروة وازدحام مرتفع 🔥';
      else if (item.count >= 1) item.trafficLevel = 'نشاط متوسط ⚡';
      else item.trafficLevel = 'إقبال هادئ ☕';
    });

    const morningShift = hoursData.filter(h => h.hour >= 8 && h.hour < 14).reduce((s, h) => s + h.count, 0);
    const eveningShift = hoursData.filter(h => h.hour >= 14 && h.hour <= 23).reduce((s, h) => s + h.count, 0);

    return {
      hoursData,
      peakHour: maxHour,
      peakHourLabel: maxHour && maxHour.count > 0 ? `${maxHour.label} (${maxHour.count} زيارات)` : 'لا توجد زيارات كافية بعد',
      morningShiftCount: morningShift,
      eveningShiftCount: eveningShift,
      busiestShift: morningShift >= eveningShift ? 'الفترة الصباحية (سحب العينات والصيام)' : 'الفترة المسائية (العيادات الخارجية)',
      recommendation: maxHour && maxHour.count > 0
        ? `ساعة الذروة اليومية القصوى هي (${maxHour.label}). يُوصى بتوفير كادر تمريض واستقبال إضافي خلال هذه الساعة لتسريع سحب العينات وتجنب تكدس المرضى.`
        : 'ساعات العمل موزعة بانتظام دون فترات ازدحام حرجة.'
    };
  }
}

window.store = new LabStore();
