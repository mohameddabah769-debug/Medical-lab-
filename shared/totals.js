/**
 * محرك حساب الإجماليات الموحد (Single Source of Truth for Order Totals)
 * يعمل على الخادم (Node.js) والمتصفح معاً لضمان تطابق الفواتير والإيصالات والخزينة 100%.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LabTotals = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  /**
   * حساب إجماليات الطلب وتفاصيل العناصر والخصم والمدفوع والباقي
   */
  function computeOrderTotals({
    requestedItems = [],
    testsCatalog = [],
    packagesCatalog = [],
    discountType = 'fixed',
    discountValue = 0,
    homeFee = 0,
    payments = []
  }) {
    const lineItems = [];
    const expandedTestIds = [];
    const seenPackageTestIds = new Set();
    let subtotal = 0;

    // 1. معالجة الباقات أولاً
    const selectedPackages = [];
    const selectedSingleTestIds = [];

    for (const itemId of requestedItems) {
      const pkg = packagesCatalog.find(p => p.id === itemId);
      if (pkg) {
        selectedPackages.push(pkg);
      } else {
        selectedSingleTestIds.push(itemId);
      }
    }

    for (const pkg of selectedPackages) {
      const pkgTests = Array.isArray(pkg.testIds) ? pkg.testIds : [];
      pkgTests.forEach(tId => {
        seenPackageTestIds.add(tId);
        if (!expandedTestIds.includes(tId)) expandedTestIds.push(tId);
      });
      const price = round2(pkg.price);
      subtotal = round2(subtotal + price);
      lineItems.push({
        id: pkg.id,
        type: 'package',
        name: pkg.nameAr || pkg.name_ar || pkg.id,
        price,
        testIds: pkgTests
      });
    }

    for (const tId of selectedSingleTestIds) {
      const test = testsCatalog.find(t => t.id === tId);
      if (test) {
        if (!expandedTestIds.includes(tId)) expandedTestIds.push(tId);
        const price = round2(test.price);
        subtotal = round2(subtotal + price);
        lineItems.push({
          id: test.id,
          type: 'test',
          code: test.code,
          name: test.nameAr || test.name_ar || test.code,
          price
        });
      }
    }

    const fee = round2(homeFee);
    const grossSubtotal = round2(subtotal + fee);

    let discountAmount = 0;
    const dVal = Math.max(0, Number(discountValue) || 0);
    if (discountType === 'percent') {
      const pct = Math.min(100, dVal);
      discountAmount = round2((subtotal * pct) / 100);
    } else {
      discountAmount = round2(Math.min(grossSubtotal, dVal));
    }

    const netAmount = round2(Math.max(0, grossSubtotal - discountAmount));

    let totalPaid = 0;
    let totalRefunded = 0;
    let lastTendered = 0;
    let lastChange = 0;

    for (const p of payments) {
      const amt = round2(p.amount);
      if (p.type === 'refund') {
        totalRefunded = round2(totalRefunded + amt);
      } else {
        totalPaid = round2(totalPaid + amt);
        if (p.tendered_amount !== undefined && p.tendered_amount !== null) {
          lastTendered = round2(p.tendered_amount);
          lastChange = round2(p.change_amount || Math.max(0, lastTendered - amt));
        }
      }
    }

    const netPaid = round2(totalPaid - totalRefunded);
    const remainingAmount = round2(Math.max(0, netAmount - totalPaid));

    return {
      lineItems,
      expandedTestIds,
      testsSubtotal: subtotal,
      homeFee: fee,
      subtotal: grossSubtotal,
      discountAmount,
      netAmount,
      paidAmount: totalPaid,
      refundedAmount: totalRefunded,
      netPaid,
      remainingAmount,
      lastTendered,
      lastChange
    };
  }

  /**
   * التحقق من عدم وجود تداخل بين باقتين أو بين تحليل وباقة مختارة
   */
  function findSelectionOverlap(newItemId, currentItemIds, packagesCatalog = [], testsCatalog = []) {
    const newPkg = packagesCatalog.find(p => p.id === newItemId);
    const currentPkgs = currentItemIds.map(id => packagesCatalog.find(p => p.id === id)).filter(Boolean);
    const currentSingleTests = currentItemIds.filter(id => !packagesCatalog.some(p => p.id === id));

    if (newPkg) {
      const newTests = new Set(newPkg.testIds || []);
      for (const existingPkg of currentPkgs) {
        const overlap = (existingPkg.testIds || []).filter(t => newTests.has(t));
        if (overlap.length > 0) {
          return {
            hasOverlap: true,
            message: `الباقة "${newPkg.nameAr}" تتداخل مع الباقة المختارة "${existingPkg.nameAr}" في ${overlap.length} تحاليل لتفادي الفوترة المزدوجة.`
          };
        }
      }
      const singleOverlap = currentSingleTests.filter(t => newTests.has(t));
      if (singleOverlap.length > 0) {
        return {
          hasOverlap: true,
          message: `الباقة "${newPkg.nameAr}" تحتوي بالفعل على تحاليل مضافة منفردة في السلة. احذف التحاليل المفردة أولاً.`
        };
      }
    } else {
      for (const existingPkg of currentPkgs) {
        if ((existingPkg.testIds || []).includes(newItemId)) {
          const t = testsCatalog.find(x => x.id === newItemId);
          return {
            hasOverlap: true,
            message: `التحليل "${t ? t.nameAr : newItemId}" مشمول بالفعل داخل باقة "${existingPkg.nameAr}" ولا يمكن محاسبة المريض عليه مرتين.`
          };
        }
      }
    }

    return { hasOverlap: false };
  }

  return {
    round2,
    computeOrderTotals,
    findSelectionOverlap
  };
}));
