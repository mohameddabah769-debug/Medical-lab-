/**
 * محرك المعادلات المخبرية التلقائية (LabCore Pro Calculated Formulas)
 * كل معادلة موثقة بتعليق طبي لمراجعة طبيب المختبر.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LabFormulas = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  function roundTo(val, digits = 1) {
    const f = Math.pow(10, digits);
    return Math.round(val * f) / f;
  }

  /**
   * حساب القيم المشتقة لطلب معين من واقع القيم المدخلة
   * @param {Object} resultsByTest - كائن { testId: { paramKey: value } }
   * @param {Object} settings - إعدادات المختبر (ptNormalMean, ptIsi)
   * @returns {Object} كائن { testId: { paramKey: { value, note } } }
   */
  function computeAll(resultsByTest = {}, settings = {}) {
    const out = {};
    const getNum = (tId, pKey) => {
      const v = resultsByTest[tId] && resultsByTest[tId][pKey];
      if (v === undefined || v === null || v === '') return null;
      const n = parseFloat(v);
      return isNaN(n) ? null : n;
    };

    // 1. eAG = 28.7 * HbA1c - 46.7 (Nathan Formula for Estimated Average Glucose)
    const hba1c = getNum('test-hba1c', 'hba1c');
    out['test-hba1c'] = {
      eag: hba1c !== null ? { value: roundTo(28.7 * hba1c - 46.7, 0), note: '28.7 × HbA1c - 46.7' } : { value: '-', note: '' }
    };

    // 2. Lipid Profile: VLDL = TG / 5, LDL (Friedewald: Chol - HDL - TG/5 if TG <= 400), Chol/HDL Ratio
    const chol = getNum('test-lipid', 'chol');
    const trig = getNum('test-lipid', 'trig');
    const hdl = getNum('test-lipid', 'hdl');
    const vldlVal = trig !== null ? roundTo(trig / 5, 1) : '-';
    let ldlObj = { value: '-', note: '' };
    if (chol !== null && hdl !== null && trig !== null) {
      if (trig > 400) {
        ldlObj = { value: '-', note: 'تجاوزت الدهون الثلاثية 400 (لا تنطبق معادلة فريدوالد)' };
      } else {
        ldlObj = { value: roundTo(chol - hdl - (trig / 5), 1), note: 'معادلة Friedewald' };
      }
    }
    const ratioVal = (chol !== null && hdl !== null && hdl > 0) ? roundTo(chol / hdl, 2) : '-';
    out['test-lipid'] = {
      vldl: { value: vldlVal, note: 'TG / 5' },
      ldl: ldlObj,
      chol_hdl: { value: ratioVal, note: 'Chol / HDL' }
    };

    // 3. INR = (Patient PT / Mean Normal PT) ^ ISI (Settings: ptNormalMean, ptIsi)
    const ptTime = getNum('test-pt', 'pt_time');
    const meanPt = Number(settings.ptNormalMean) || 12.0;
    const isi = Number(settings.ptIsi) || 1.1;
    out['test-pt'] = {
      inr: (ptTime !== null && meanPt > 0)
        ? { value: roundTo(Math.pow(ptTime / meanPt, isi), 2), note: `(PT/${meanPt})^${isi}` }
        : { value: '-', note: '' }
    };

    // 4. CBC Red Cell Indices: MCV = (HCT * 10) / RBC, MCH = (Hb * 10) / RBC, MCHC = (Hb * 100) / HCT
    const rbc = getNum('test-cbc', 'rbc');
    const hb = getNum('test-cbc', 'hb');
    const hct = getNum('test-cbc', 'hct');
    out['test-cbc'] = {
      mcv: (hct !== null && rbc !== null && rbc > 0) ? { value: roundTo((hct * 10) / rbc, 1), note: '(HCT×10)/RBC' } : { value: null, note: '' },
      mch: (hb !== null && rbc !== null && rbc > 0) ? { value: roundTo((hb * 10) / rbc, 1), note: '(Hb×10)/RBC' } : { value: null, note: '' },
      mchc: (hb !== null && hct !== null && hct > 0) ? { value: roundTo((hb * 100) / hct, 1), note: '(Hb×100)/HCT' } : { value: null, note: '' }
    };

    return out;
  }

  return {
    computeAll
  };
}));
