/**
 * محرك المدى المرجعي وتقييم النتائج الموحد (Single Source of Truth for Reference Ranges)
 * يعمل على الخادم (Node.js) والمتصفح معاً.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LabRanges = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  function ageToDays(age, unit = 'years') {
    const n = Number(age) || 0;
    if (unit === 'days') return n;
    if (unit === 'months') return n * 30.4375;
    return n * 365.25;
  }

  function selectReferenceRange(param, patient = {}, customRanges = [], analyzer = null) {
    const gender = patient.gender || 'male';
    const isPregnant = Boolean(patient.isPregnant || patient.is_pregnant);
    const pAgeDays = ageToDays(patient.age || 0, patient.ageUnit || patient.age_unit || 'years');

    // 1. أولوية للجداول التفصيلية (حسب العمر/الجنس/الحمل/الجهاز)
    if (Array.isArray(customRanges) && customRanges.length > 0) {
      const candidates = customRanges.filter(r => {
        if (r.gender && r.gender !== 'any' && r.gender !== gender) return false;
        if (r.pregnancy === 'yes' && !isPregnant) return false;
        if (r.analyzer && analyzer && r.analyzer !== analyzer) return false;
        if (r.analyzer && !analyzer) return false;
        if (r.age_from !== null && r.age_from !== undefined && pAgeDays < ageToDays(r.age_from, r.age_unit || 'years')) return false;
        if (r.age_to !== null && r.age_to !== undefined && pAgeDays > ageToDays(r.age_to, r.age_unit || 'years')) return false;
        return true;
      });

      if (candidates.length > 0) {
        // ترتيب حسب التخصيص الأعلى (الجهاز > الحمل > الجنس > الفئة العمرية)
        candidates.sort((a, b) => {
          const score = (x) =>
            (x.analyzer ? 8 : 0) +
            (x.pregnancy === 'yes' ? 4 : 0) +
            (x.gender !== 'any' ? 2 : 0) +
            (x.age_from !== null || x.age_to !== null ? 1 : 0);
          return score(b) - score(a);
        });
        const best = candidates[0];
        return {
          min: best.low_val !== undefined ? best.low_val : best.lowVal,
          max: best.high_val !== undefined ? best.high_val : best.highVal,
          unit: param.unit || '',
          source: best.pregnancy === 'yes' ? 'حمل' : (best.gender !== 'any' ? (best.gender === 'female' ? 'أنثى' : 'ذكر') : 'مخصص')
        };
      }
    }

    // 2. المدى الافتراضي من المعامل (ذكر / أنثى)
    let min = param.min_val !== undefined ? param.min_val : param.min;
    let max = param.max_val !== undefined ? param.max_val : param.max;
    let source = 'قياسي';

    if (gender === 'female') {
      const fMin = param.female_min !== undefined ? param.female_min : param.femaleMin;
      const fMax = param.female_max !== undefined ? param.female_max : param.femaleMax;
      if (fMin !== null && fMin !== undefined) {
        min = fMin;
        source = 'أنثى';
      }
      if (fMax !== null && fMax !== undefined) {
        max = fMax;
        source = 'أنثى';
      }
    }

    return { min, max, unit: param.unit || '', source };
  }

  function formatRangeText(min, max, unit = '', resultType = 'numeric', normalChoice = 'سلبي') {
    if (resultType === 'choice') {
      return `Normal: ${normalChoice || 'سلبي'}`;
    }
    if (resultType === 'text' || resultType === 'culture') {
      return '';
    }
    const hasMin = min !== null && min !== undefined && min !== '';
    const hasMax = max !== null && max !== undefined && max !== '';
    if (hasMin && hasMax && Number(min) === 0 && Number(max) === 0) {
      return '';
    }
    if (hasMin && hasMax) {
      return `${min} - ${max}${unit ? ' ' + unit : ''}`;
    }
    if (hasMax) {
      return `< ${max}${unit ? ' ' + unit : ''}`;
    }
    if (hasMin) {
      return `> ${min}${unit ? ' ' + unit : ''}`;
    }
    return '-';
  }

  function evaluateResult({ value, min, max, criticalLow = null, criticalHigh = null, resultType = 'numeric', normalChoice = 'سلبي', isNotPerformed = false }) {
    if (isNotPerformed) {
      return { status: 'CANCELLED', label: 'لم يُجرَ', badgeText: 'N/P', cssClass: 'flag-muted', printClass: 'print-flag-muted', isAbnormal: false, isCritical: false };
    }
    if (value === undefined || value === null || String(value).trim() === '') {
      return { status: 'EMPTY', label: '-', badgeText: '', cssClass: '', printClass: '', isAbnormal: false, isCritical: false };
    }
    if (resultType === 'choice') {
      const norm = String(normalChoice || 'سلبي').trim();
      const valStr = String(value).trim();
      const isNormal = valStr === norm;
      return {
        status: isNormal ? 'NORMAL' : 'ABNORMAL',
        label: isNormal ? 'طبيعي ✓' : 'غير طبيعي ▲',
        badgeText: isNormal ? 'NORMAL' : 'ABNORMAL',
        cssClass: isNormal ? 'flag-normal' : 'flag-high',
        printClass: isNormal ? 'print-flag-normal' : 'print-flag-high',
        isAbnormal: !isNormal,
        isCritical: false
      };
    }
    if (resultType === 'text' || resultType === 'culture') {
      return { status: 'TEXT', label: 'نصي', badgeText: '', cssClass: 'flag-normal', printClass: 'print-flag-normal', isAbnormal: false, isCritical: false };
    }

    const num = parseFloat(value);
    if (isNaN(num)) {
      return { status: 'TEXT', label: String(value), badgeText: '', cssClass: 'flag-normal', printClass: 'print-flag-normal', isAbnormal: false, isCritical: false };
    }

    if (criticalLow !== null && criticalLow !== undefined && criticalLow !== '' && num <= Number(criticalLow)) {
      return { status: 'CRITICAL_LOW', label: 'حرج منخفض ⚠', badgeText: 'CRITICAL', cssClass: 'flag-critical', printClass: 'print-flag-critical', isAbnormal: true, isCritical: true };
    }
    if (criticalHigh !== null && criticalHigh !== undefined && criticalHigh !== '' && num >= Number(criticalHigh)) {
      return { status: 'CRITICAL_HIGH', label: 'حرج مرتفع ⚠', badgeText: 'CRITICAL', cssClass: 'flag-critical', printClass: 'print-flag-critical', isAbnormal: true, isCritical: true };
    }
    if (min !== null && min !== undefined && min !== '' && num < Number(min)) {
      return { status: 'LOW', label: 'منخفض ▼ (Low)', badgeText: 'LOW', cssClass: 'flag-low', printClass: 'print-flag-low', isAbnormal: true, isCritical: false };
    }
    if (max !== null && max !== undefined && max !== '' && num > Number(max)) {
      return { status: 'HIGH', label: 'مرتفع ▲ (High)', badgeText: 'HIGH', cssClass: 'flag-high', printClass: 'print-flag-high', isAbnormal: true, isCritical: false };
    }
    return { status: 'NORMAL', label: 'طبيعي ✓ (Normal)', badgeText: 'NORMAL', cssClass: 'flag-normal', printClass: 'print-flag-normal', isAbnormal: false, isCritical: false };
  }

  return {
    ageToDays,
    selectReferenceRange,
    formatRangeText,
    evaluateResult
  };
}));
