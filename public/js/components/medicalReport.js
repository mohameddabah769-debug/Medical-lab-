/**
 * نظام إدارة المختبرات الطبية - LabCore Pro
 * موديول التقرير الطبي والطباعة الرسمية A4 القياسية (Medical Report Component)
 */

window.MedicalReportComponent = {
  reportLang: 'ar',

  render() {
    const container = document.getElementById("view-medical-report");
    if (!container) return;
    const isEn = this.reportLang === 'en';

    const orders = window.store.state.orders;
    let activeOrderId = window.store.state.activeOrderId;

    if (!activeOrderId || !window.store.getOrder(activeOrderId)) {
      const firstReady = orders.find(o => o.status === "validated") || orders[0];
      if (firstReady) {
        activeOrderId = firstReady.id;
        window.store.state.activeOrderId = activeOrderId;
      }
    }

    const order = window.store.getOrder(activeOrderId);
    const patient = order ? window.store.getPatient(order.patientId) : null;
    const lab = window.store.state.labProfile;

    container.innerHTML = `
      <!-- شريط أدوات التقرير (يختفي عند الطباعة) -->
      <div class="card no-print" style="margin-bottom:20px; padding:14px 20px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <div style="display:flex; align-items:center; gap:12px;">
            <label style="font-weight:700; font-size:0.9rem;">اختر العينة / المريض للمعاينة والطباعة:</label>
            <select id="select-report-order" class="form-control" style="width:280px; padding:6px 12px;">
              ${orders.map(o => {
                const p = window.store.getPatient(o.patientId) || { name: "غير محدد" };
                return `
                  <option value="${o.id}" ${o.id === activeOrderId ? 'selected' : ''}>
                    ${o.barcode} - ${p.name} (${o.status === 'validated' ? 'معتمد' : 'مسودة'})
                  </option>
                `;
              }).join("")}
            </select>
          </div>

          <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
            <select id="select-report-lang" class="form-control" style="width:155px; padding:5px 10px; font-size:0.84rem;" title="لغة طباعة التقرير">
              <option value="ar" ${!isEn ? 'selected' : ''}>تقرير عربي (RTL)</option>
              <option value="en" ${isEn ? 'selected' : ''}>English Report (LTR)</option>
            </select>

            <button id="btn-download-pdf" class="btn btn-sm" style="background-color:#dc2626; color:#ffffff; font-weight:700;" ${!order || order.status !== 'validated' ? 'title="متاح فقط للتقارير المعتمدة"' : ''}>
              <i data-lucide="file-down"></i>
              <span>تحميل PDF</span>
            </button>

            <button id="btn-whatsapp-notify" class="btn btn-sm" style="background-color:#25d366; color:#ffffff; font-weight:700; box-shadow:0 2px 8px rgba(37,211,102,0.3);" title="مشاركة ملف التقرير أو إرسال إشعار على واتساب المريض">
              <i data-lucide="message-circle"></i>
              <span>إرسال واتساب</span>
            </button>

            <button id="btn-back-to-results" class="btn btn-outline btn-sm">
              <i data-lucide="arrow-right"></i>
              <span>العودة لإدخال النتائج</span>
            </button>

            <button id="btn-trigger-print" class="btn btn-primary btn-sm" style="box-shadow:0 2px 10px var(--primary-glow);">
              <i data-lucide="printer"></i>
              <span>طباعة التقرير الطبي الرسمي (A4 / PDF)</span>
            </button>
          </div>
        </div>
      </div>

      ${!order || !patient ? `
        <div class="card" style="text-align:center; padding:50px; color:var(--text-muted);">
          يرجى اختيار مريض لعرض وطباعة تقريره الطبي.
        </div>
      ` : `
        <!-- صفحة التقرير الطبي A4 المعيارية الرسمية -->
        <div class="print-page card" dir="${isEn ? 'ltr' : 'rtl'}" style="background:#ffffff; color:#0f172a; max-width:850px; margin:0 auto; padding:32px 36px; border:1px solid #cbd5e1; box-shadow:var(--shadow-lg); font-family:var(--font-sans); position:relative; text-align:${isEn ? 'left' : 'right'};">
          
          ${order.status !== 'validated' ? `
            <div style="position:absolute; top:42%; left:50%; transform:translate(-50%,-50%) rotate(-25deg); font-size:2.6rem; font-weight:900; color:rgba(220,38,38,0.16); border:4px dashed rgba(220,38,38,0.22); padding:10px 28px; border-radius:12px; pointer-events:none; z-index:2; white-space:nowrap;">
              نتيجة مبدئية - غير معتمدة
            </div>
          ` : ''}

          <!-- ترويسة التقرير الرسمية -->
          <div class="print-header" style="border-bottom:2.5px solid #0284c7; padding-bottom:14px; margin-bottom:16px; display:flex; justify-content:space-between; align-items:center;">
            <div style="display:flex; align-items:center; gap:16px;">
              <div style="width:56px; height:56px; border-radius:10px; overflow:hidden; background:#fff; border:1px solid #e2e8f0; display:flex; align-items:center; justify-content:center;">
                <img src="assets/serum-logo.jpg" alt="شعار المعمل" style="width:100%; height:100%; object-fit:cover;" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" />
                <div style="display:none; width:100%; height:100%; background:linear-gradient(135deg, #0284c7, #0369a1); align-items:center; justify-content:center; color:#fff; font-size:26px;">
                  <i data-lucide="microscope"></i>
                </div>
              </div>
              <div>
                <h1 style="font-size:1.35rem; font-weight:900; color:#0284c7; margin:0; line-height:1.2;">${lab.nameAr}</h1>
                <div style="font-size:0.85rem; font-weight:700; color:#334155;">${lab.nameEn}</div>
                <div style="font-size:0.75rem; color:#64748b; margin-top:2px;">ترخيص وزارة الصحة: ${lab.licenseNo} | مدير المعمل: ${lab.directorName}</div>
              </div>
            </div>

            <div style="text-align:left; font-size:0.78rem; color:#475569; direction:ltr;">
              <div>${lab.address}</div>
              <div>Tel: ${lab.phone}</div>
              <div>Email: ${lab.email}</div>
            </div>
          </div>

          <!-- بطاقة بيانات المريض والزيارة -->
          <div class="patient-info-box" style="background-color:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; padding:12px 18px; margin-bottom:18px;">
            <div style="display:grid; grid-template-columns: repeat(3, 1fr); gap:8px 16px; font-size:0.88rem;">
              <div><span style="color:#64748b; font-weight:600;">${isEn ? 'Patient Name:' : 'اسم المريض:'}</span> <strong>${patient.name}</strong></div>
              <div><span style="color:#64748b; font-weight:600;">${isEn ? 'Patient ID:' : 'كود المريض:'}</span> <strong style="font-family:var(--font-mono);">${patient.id}</strong></div>
              <div><span style="color:#64748b; font-weight:600;">${isEn ? 'Age / Gender:' : 'السن / النوع:'}</span> <strong>${patient.age} ${isEn ? 'yrs' : 'سنة'} (${isEn ? (patient.gender === 'male' ? 'Male' : 'Female') : (patient.gender === 'male' ? 'ذكر' : 'أنثى')})</strong></div>
              <div><span style="color:#64748b; font-weight:600;">${isEn ? 'Ref. Doctor:' : 'الطبيب المعالج:'}</span> <strong>${patient.doctor || (isEn ? 'Self-Referred' : 'طلب مباشر')}</strong></div>
              <div><span style="color:#64748b; font-weight:600;">${isEn ? 'Collection Date:' : 'تاريخ السحب:'}</span> <strong>${new Date(order.createdAt).toLocaleDateString(isEn ? 'en-GB' : 'ar-EG')}</strong></div>
              <div><span style="color:#64748b; font-weight:600;">${isEn ? 'Validation Date:' : 'تاريخ الاعتماد:'}</span> <strong>${order.validatedAt ? new Date(order.validatedAt).toLocaleDateString(isEn ? 'en-GB' : 'ar-EG') : (isEn ? 'Draft - Pending' : 'مسودة قيد المراجعة')}</strong></div>
            </div>

            <div style="margin-top:10px; border-top:1px dashed #e2e8f0; padding-top:8px; display:flex; justify-content:space-between; align-items:center;">
              <div style="font-size:0.8rem; color:#64748b;">
                حالة التقرير: <span style="font-weight:700; color:${order.status === 'validated' ? '#059669' : '#d97706'};">${order.status === 'validated' ? 'معتمد رسمياً للطباعة' : 'تقرير أولي غير معتمد'}</span>
              </div>
              <div>
                ${window.LabBarcode.renderBarcodeSVG(order.barcode, 150, 32)}
              </div>
            </div>
          </div>

          <!-- جداول نتائج الفحوصات الطبية -->
          <div style="margin-bottom:24px;">
            ${order.testsRequested.map(testId => {
              const testObj = window.store.state.tests.find(t => t.id === testId);
              if (!testObj) return '';

              const testResults = order.results[testId] || {};

              return `
                <div style="margin-bottom:18px;">
                  <div class="report-section-title" style="background:#e0f2fe; color:#0369a1; padding:6px 14px; font-weight:800; font-size:0.95rem; border-${isEn ? 'left' : 'right'}:4px solid #0284c7; margin-bottom:8px; display:flex; justify-content:space-between; align-items:center;">
                    <span>${isEn ? (testObj.nameEn || testObj.nameAr) : `${testObj.nameAr} (${testObj.nameEn})`}</span>
                    <span style="font-size:0.8rem; font-weight:600; color:#0284c7;">[ ${testObj.category} ]</span>
                  </div>

                  ${(testObj.resultType === 'culture' || testObj.result_type === 'culture') ? (() => {
                    const pKey = (testObj.parameters && testObj.parameters[0]?.key) || 'culture_report';
                    const rawVal = testResults[pKey] || testResults.culture_report || testResults.result || Object.values(testResults)[0] || '';
                    const meta = (order.resultMeta?.[testId]?.[pKey]) || (order.resultMeta?.[testId]?.result) || {};
                    if (meta.isNotPerformed) {
                      return `<div style="padding:10px; border:1px solid #cbd5e1; color:#b45309;">${isEn ? 'Not Performed' : 'لم يُجرَ'} (${meta.notPerformedReason || ''})</div>`;
                    }
                    let cObj = { organism: '', colonyCount: '', antibiotics: {} };
                    try { if (rawVal && rawVal.startsWith('{')) cObj = JSON.parse(rawVal); } catch (_) {}
                    const abs = Object.entries(cObj.antibiotics || {});
                    return `
                      <div style="border:1px solid #cbd5e1; border-radius:6px; padding:12px; font-size:0.86rem;">
                        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:10px;">
                          <div><strong>${isEn ? 'Isolated Organism:' : 'الميكروب المعزول:'}</strong> <span dir="ltr">${cObj.organism || '-'}</span></div>
                          <div><strong>${isEn ? 'Colony Count:' : 'العد البكتيري:'}</strong> <span dir="ltr">${cObj.colonyCount || '-'}</span></div>
                        </div>
                        ${abs.length > 0 ? `
                          <table style="width:100%; border-collapse:collapse; font-size:0.82rem;">
                            <thead>
                              <tr style="background:#f1f5f9;">
                                <th style="padding:5px 8px; border:1px solid #cbd5e1; text-align:${isEn ? 'left' : 'right'};">${isEn ? 'Antibiotic' : 'المضاد الحيوي'}</th>
                                <th style="padding:5px 8px; border:1px solid #cbd5e1; text-align:center;">${isEn ? 'Sensitivity (S / I / R)' : 'الحساسية'}</th>
                              </tr>
                            </thead>
                            <tbody>
                              ${abs.map(([abName, sens]) => `
                                <tr>
                                  <td style="padding:5px 8px; border:1px solid #cbd5e1;" dir="ltr">${abName}</td>
                                  <td style="padding:5px 8px; border:1px solid #cbd5e1; text-align:center; font-weight:800; color:${sens === 'S' ? '#059669' : (sens === 'R' ? '#dc2626' : '#d97706')};">
                                    ${sens === 'S' ? 'S (Sensitive / حساس)' : (sens === 'R' ? 'R (Resistant / مقاوم)' : 'I (Intermediate / متوسط)')}
                                  </td>
                                </tr>
                              `).join('')}
                            </tbody>
                          </table>
                        ` : `<div style="color:#64748b;">${isEn ? 'No antibiotic sensitivity panel recorded.' : 'لم يتم تسجيل جدول مضادات حيوية.'}</div>`}
                      </div>
                    `;
                  })() : `
                  <table class="print-results-table" style="width:100%; border-collapse:collapse; font-size:0.88rem; margin-bottom:10px;">
                    <thead>
                      <tr style="background:#f1f5f9; border-bottom:1.5px solid #cbd5e1;">
                        <th style="padding:7px 10px; text-align:${isEn ? 'left' : 'right'}; border:1px solid #cbd5e1;">${isEn ? 'Test Parameter' : 'المتغير الطبي (Test Parameter)'}</th>
                        <th style="padding:7px 10px; text-align:${isEn ? 'left' : 'right'}; border:1px solid #cbd5e1; width:130px;">${isEn ? 'Result' : 'النتيجة (Result)'}</th>
                        <th style="padding:7px 10px; text-align:center; border:1px solid #cbd5e1; width:90px;">${isEn ? 'Flag' : 'التقييم (Flag)'}</th>
                        <th style="padding:7px 10px; text-align:${isEn ? 'left' : 'right'}; border:1px solid #cbd5e1; width:130px;">${isEn ? 'Unit' : 'الوحدة (Unit)'}</th>
                        <th style="padding:7px 10px; text-align:${isEn ? 'left' : 'right'}; border:1px solid #cbd5e1; width:160px;">${isEn ? 'Ref. Range' : 'المدى الطبيعي (Ref. Range)'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${(testObj.parameters && testObj.parameters.length > 0 ? testObj.parameters : [{ key: 'result', name: testObj.nameAr, unit: '' }]).map(param => {
                        const rType = testObj.resultType || testObj.result_type || 'numeric';
                        const normalChoice = testObj.normalChoice || testObj.normal_choice || 'سلبي';
                        const customRanges = (testObj.referenceRanges || []).filter(r => r.param_key === param.key);
                        const range = window.LabRanges.selectReferenceRange(param, patient || {}, customRanges);
                        const val = testResults[param.key];
                        const meta = (order.resultMeta?.[testId]?.[param.key]) || {};
                        const evaluation = window.LabRanges.evaluateResult({
                          value: val,
                          min: range.min,
                          max: range.max,
                          criticalLow: param.criticalLow,
                          criticalHigh: param.criticalHigh,
                          resultType: rType,
                          normalChoice,
                          isNotPerformed: meta.isNotPerformed
                        });
                        const rangeText = window.LabRanges.formatRangeText(range.min, range.max, '', rType, normalChoice);

                        // البحث عن آخر نتيجة سابقة لنفس المريض ونفس التحليل
                        const prevOrders = (window.store.state.orders || []).filter(o =>
                          o.patientId === order.patientId &&
                          o.id !== order.id &&
                          o.status !== 'cancelled' &&
                          new Date(o.createdAt) < new Date(order.createdAt) &&
                          o.results?.[testId]?.[param.key] !== undefined &&
                          o.results[testId][param.key] !== ''
                        );
                        const prevVal = prevOrders[0] ? prevOrders[0].results[testId][param.key] : null;

                        const valCell = meta.isNotPerformed
                          ? `<span style="color:#b45309; font-size:0.82rem;">لم يُجرَ (${meta.notPerformedReason || 'ملغي'})</span>`
                          : (val !== undefined && val !== ''
                            ? `<bdi dir="ltr" style="unicode-bidi:isolate;">${val}</bdi>${prevVal !== null ? ` <span style="font-size:0.72rem; color:#64748b; font-weight:400;">(السابق: <bdi dir="ltr">${prevVal}</bdi>)</span>` : ''}`
                            : '<span style="color:#94a3b8;">لم يرصد</span>');

                        let flagHtml = '-';
                        if (evaluation.isCritical) {
                          flagHtml = '<span class="print-flag-critical" style="color:#b91c1c; background:#fee2e2; padding:2px 6px; border-radius:4px; font-weight:900;">⚠ حرج CRITICAL</span>';
                        } else if (evaluation.status === 'HIGH' || evaluation.status === 'ABNORMAL') {
                          flagHtml = `<span class="print-flag-high" style="color:#dc2626; font-weight:900;">▲ ${evaluation.badgeText}</span>`;
                        } else if (evaluation.status === 'LOW') {
                          flagHtml = '<span class="print-flag-low" style="color:#2563eb; font-weight:900;">▼ LOW</span>';
                        } else if (evaluation.status === 'NORMAL') {
                          flagHtml = '<span class="print-flag-normal" style="color:#059669;">NORMAL</span>';
                        } else if (evaluation.status === 'CANCELLED') {
                          flagHtml = '<span style="color:#b45309;">لم يُجرَ</span>';
                        }

                        return `
                          <tr style="border-bottom:1px solid #e2e8f0;">
                            <td style="padding:7px 10px; border:1px solid #cbd5e1; font-weight:600; color:#1e293b;">
                              ${param.name}
                            </td>
                            <td style="padding:7px 10px; border:1px solid #cbd5e1; font-family:var(--font-mono); font-weight:800; font-size:0.95rem;">
                              ${valCell}
                            </td>
                            <td style="padding:7px 10px; border:1px solid #cbd5e1; text-align:center; font-weight:800; font-size:0.82rem;">
                              ${flagHtml}
                            </td>
                            <td style="padding:7px 10px; border:1px solid #cbd5e1; font-family:var(--font-mono); color:#475569; font-size:0.82rem;">
                              <bdi dir="ltr" style="unicode-bidi:isolate;">${param.unit || '-'}</bdi>
                            </td>
                            <td style="padding:7px 10px; border:1px solid #cbd5e1; color:#475569; font-size:0.82rem;">
                              <bdi dir="ltr" style="unicode-bidi:isolate;">${rangeText || '-'}</bdi>
                            </td>
                          </tr>
                        `;
                      }).join("")}
                    </tbody>
                  </table>
                  `}
                </div>
              `;
            }).join("")}
          </div>

          <!-- الملاحظات الطبية للاستشاري -->
          ${order.doctorNotes ? `
            <div style="background:#fffbeb; border:1px solid #fef3c7; border-right:4px solid #f59e0b; border-radius:6px; padding:10px 14px; margin-bottom:20px; font-size:0.85rem;">
              <strong style="color:#92400e; display:block; margin-bottom:4px;">ملاحظات الطبيب الاستشاري:</strong>
              <div style="color:#78350f;">${order.doctorNotes}</div>
            </div>
          ` : ''}

          <!-- تذييل التقرير وتوقيع مدير المعمل والختم -->
          <div class="print-footer-container" style="display:flex; justify-content:space-between; align-items:flex-end; border-top:1.5px dashed #cbd5e1; padding-top:16px; margin-top:20px;">
            <div style="text-align:center; width:220px;">
              ${lab.signatureHeading ? `
              <div style="font-weight:800; font-size:0.92rem; color:#1e293b; margin-bottom:28px;">
                ${lab.signatureHeading}
              </div>
              ` : `<div style="height:28px;"></div>`}
              <div style="border-top:1px solid #475569; padding-top:4px; font-weight:700; font-size:0.85rem; color:#334155;">
                ${order.validatedBy || lab.directorName}
              </div>
              ${lab.directorTitle ? `<div style="font-size:0.75rem; color:#64748b;">${lab.directorTitle}</div>` : ''}
            </div>

            ${order.status === 'validated' ? `
            <!-- ختم المعمل الدائري الرقمي -->
            <div class="lab-stamp-box" style="width:115px; height:115px; border:2.5px dashed #0284c7; border-radius:50%; display:flex; flex-direction:column; align-items:center; justify-content:center; color:#0284c7; font-weight:800; font-size:0.75rem; text-align:center; transform:rotate(-8deg); background:rgba(2,132,199,0.03);">
              <div style="font-size:0.65rem; border-bottom:1px solid #0284c7; padding-bottom:2px; margin-bottom:2px;">معتمد رسمياً</div>
              <div style="font-size:0.8rem;">${lab.nameAr}</div>
              <div style="font-size:0.65rem; font-family:var(--font-mono);">${order.barcode}</div>
              <div style="font-size:0.6rem; color:#64748b;">OFFICIALLY VALIDATED</div>
            </div>
            <!-- رمز التحقق QR -->
            <div style="text-align:center; display:flex; flex-direction:column; align-items:center; gap:4px;">
              <img src="/api/orders/${order.id}/qr" alt="QR للتحقق" style="width:76px; height:76px; border:1px solid #cbd5e1; border-radius:6px; padding:2px; background:#fff;" />
              <div style="font-size:0.66rem; color:#475569; font-weight:700;">امسح للتحقق من التقرير</div>
              <div style="font-size:0.62rem; font-family:var(--font-mono); color:#64748b; direction:ltr;">${order.verificationHash || order.id}</div>
            </div>
            ` : `
            <div style="padding:8px 14px; border:1.5px dashed #dc2626; border-radius:6px; color:#dc2626; font-weight:700; font-size:0.8rem;">
              تقرير أولي بدون ختم رسمي
            </div>
            `}
          </div>

          <div class="print-legal-notice" style="text-align:center; font-size:0.75rem; color:#64748b; margin-top:16px; border-top:1px solid #f1f5f9; padding-top:8px;">
            ${lab.footerNotice}
          </div>

          <!-- شريط حفظ حقوق الطبع والنشر والبرمجة وحماية الملكية الفكرية -->
          <div class="print-copyright-bar" style="margin-top:14px; padding:6px 12px; border-top:1.5px solid #0284c7; display:flex; justify-content:space-between; align-items:center; font-size:0.72rem; color:#475569; background:#f8fafc; border-radius:4px;">
            <div>
              <strong>سند لتطوير البرمجيات (Sanad Digital)</strong> — تم تطوير وبرمجة النظام: <strong>م/ محمد الدباح</strong> (01501084747)
            </div>
            <div style="direction:ltr; font-family:var(--font-mono); font-size:0.68rem; color:#64748b;">
              All Rights Reserved © 2026 • Encrypted Medical Document
            </div>
          </div>
          <div style="text-align:center; font-size:0.65rem; color:#94a3b8; margin-top:4px;">
            وثيقة طبية رسمية مشفرة بباركود رقمي — يُحظر التلاعب بالنتائج أو نسخ أو إعادة هندسة النظام دون ترخيص كتابي بموجب قوانين حماية الملكية الفكرية.
          </div>
        </div>
      `}
    `;

    if (window.lucide) window.lucide.createIcons();

    this.initEventListeners(activeOrderId);
  },

  initEventListeners(activeOrderId) {
    const container = document.getElementById("view-medical-report");
    if (!container) return;

    // تبديل لغة التقرير (عربي / إنجليزي)
    const selectLang = document.getElementById("select-report-lang");
    if (selectLang) {
      selectLang.addEventListener("change", (e) => {
        this.reportLang = e.target.value;
        this.render();
      });
    }

    // تبديل العينة من القائمة المنسدلة
    const selectOrder = document.getElementById("select-report-order");
    if (selectOrder) {
      selectOrder.addEventListener("change", (e) => {
        const orderId = e.target.value;
        window.store.setView("medical-report", orderId);
      });
    }

    // زر الطباعة
    const printBtn = document.getElementById("btn-trigger-print");
    if (printBtn) {
      printBtn.addEventListener("click", () => {
        window.printDocument('report');
      });
    }

    // زر تحميل PDF حقيقي من السيرفر
    const pdfBtn = document.getElementById("btn-download-pdf");
    if (pdfBtn) {
      pdfBtn.addEventListener("click", async () => {
        const order = window.store.getOrder(activeOrderId);
        if (!order || order.status !== 'validated') {
          window.app.showToast("لا يمكن تحميل PDF لتقرير غير معتمد. اعتمد النتائج أولاً.", "error");
          return;
        }
        try {
          const blob = await this.fetchReportPdfBlob(order.id);
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `report-${order.barcode}.pdf`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          window.app.showToast("تم تحميل ملف PDF الرسمي بنجاح", "success");
        } catch (err) {
          window.app.showToast(err.message || "تعذر تحميل ملف PDF", "error");
        }
      });
    }

    // زر إرسال واتساب للمريض بالنتيجة (مشاركة ملف حقيقية أو تنزيل PDF + فتح واتساب)
    const waBtn = document.getElementById("btn-whatsapp-notify");
    if (waBtn) {
      waBtn.addEventListener("click", async () => {
        const order = window.store.getOrder(activeOrderId);
        if (!order || order.status !== 'validated') {
          window.app.showToast("لا يمكن إرسال تقرير غير معتمد عبر واتساب", "error");
          return;
        }
        const patient = window.store.getPatient(order.patientId);
        const lab = window.store.state.labProfile;

        if (!patient || !patient.phone || patient.phone.trim().length < 6) {
          window.app.showToast("المريض ليس لديه رقم هاتف صحيح مسجل لإرسال واتساب", "error");
          return;
        }

        let phone = patient.phone.replace(/[^0-9]/g, '');
        if (phone.startsWith('01')) {
          phone = '20' + phone.substring(1);
        }

        const testNames = order.testsRequested.map(tId => {
          const t = window.store.state.tests.find(item => item.id === tId);
          return t ? t.nameAr : tId;
        }).join("، ");

        const msg = `السلام عليكم أ/ ${patient.name}،\nنود إعلامكم بأن نتائج تحاليلكم الطبية [${testNames}] بمختبر "${lab.nameAr}" (كود العينة: ${order.barcode}) قد تم فحصها واعتمادها رسمياً.`;

        try {
          const blob = await this.fetchReportPdfBlob(order.id);
          const pdfFile = new File([blob], `report-${order.barcode}.pdf`, { type: 'application/pdf' });
          if (navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
            await navigator.share({
              files: [pdfFile],
              title: `تقرير تحاليل - ${patient.name}`,
              text: msg
            });
            window.app.showToast("تمت مشاركة ملف التقرير PDF بنجاح", "success");
            return;
          }
          // في أجهزة الكمبيوتر: تنزيل PDF تلقائياً ثم فتح محادثة واتساب مع تعليمات الإرفاق
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `report-${order.barcode}.pdf`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (err) {
          window.app.showToast(err.message || "تعذر تجهيز ملف PDF للمشاركة", "error");
          return;
        }

        const waUrl = `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
        window.open(waUrl, '_blank');
        window.app.showToast("تم تنزيل ملف PDF وفتح واتساب — قم بإرفاق الملف المحمل في المحادثة", "info");
      });
    }

    // زر العودة لإدخال النتائج
    const backBtn = document.getElementById("btn-back-to-results");
    if (backBtn) {
      backBtn.addEventListener("click", () => {
        window.store.setView("results", activeOrderId);
      });
    }
  },

  async fetchReportPdfBlob(orderId) {
    const token = window.store?.state?.token || localStorage.getItem('LABCORE_SESSION_TOKEN');
    const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/pdf`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error || 'فشل تحميل PDF');
    }
    return res.blob();
  }
};
