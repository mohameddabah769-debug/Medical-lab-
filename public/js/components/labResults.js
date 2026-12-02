/**
 * نظام إدارة المختبرات الطبية - LabCore Pro
 * موديول إدخال النتائج والمراجعة الطبية والاعتماد (Lab Results & Validation)
 */

window.LabResultsComponent = {
  render() {
    const container = document.getElementById("view-results");
    if (!container) return;

    const orders = window.store.state.orders;
    let activeOrderId = window.store.state.activeOrderId;

    // إذا لم يكن هناك طلب محدد، نختار أول طلب معلق أو أول طلب في القائمة
    if (!activeOrderId || !window.store.getOrder(activeOrderId)) {
      const firstPending = orders.find(o => o.status === "pending") || orders[0];
      if (firstPending) {
        activeOrderId = firstPending.id;
        window.store.state.activeOrderId = activeOrderId;
      }
    }

    const currentOrder = window.store.getOrder(activeOrderId);
    const currentPatient = currentOrder ? window.store.getPatient(currentOrder.patientId) : null;

    container.innerHTML = `
      <div style="display:grid; grid-template-columns: 320px 1fr; gap:22px; align-items:start;">
        
        <!-- القائمة الجانبية للعينات والطلبات -->
        <div class="card" style="padding:16px;">
          <div class="card-header" style="margin-bottom:12px; padding-bottom:8px;">
            <div class="card-title" style="font-size:1rem;">
              <i data-lucide="inbox"></i>
              <span>قائمة العينات (${orders.length})</span>
            </div>
          </div>

          <div style="margin-bottom:12px;">
            <input type="text" id="order-search-filter" class="form-control" placeholder="بحث برقم الباركود أو المريض..." style="font-size:0.85rem;" />
          </div>

          <!-- قائمة العينات القابلة للتمرير -->
          <div style="max-height:550px; overflow-y:auto; display:flex; flex-direction:column; gap:8px;" id="order-items-list">
            ${orders.map(o => {
              const p = window.store.getPatient(o.patientId) || { name: "غير محدد" };
              const isSelected = o.id === activeOrderId;
              
              let statusLabel = '';
              let statusClass = '';
              if (o.status === 'validated') {
                statusLabel = 'معتمد';
                statusClass = 'badge-success';
              } else if (o.status === 'completed') {
                statusLabel = 'بانتظار الاعتماد';
                statusClass = 'badge-info';
              } else {
                statusLabel = 'قيد الإدخال';
                statusClass = 'badge-pending';
              }

              return `
                <div class="order-list-card ${isSelected ? 'selected' : ''}" data-order-id="${o.id}" 
                     data-search="${o.barcode.toLowerCase()} ${p.name.toLowerCase()}"
                     style="padding:10px 12px; border-radius:var(--radius-md); border:1px solid ${isSelected ? 'var(--primary)' : 'var(--border-color)'}; background-color:${isSelected ? 'var(--primary-light)' : 'var(--bg-card)'}; cursor:pointer; transition:all var(--transition-fast);">
                  <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                    <strong style="font-family:var(--font-mono); color:${isSelected ? 'var(--primary)' : 'var(--text-primary)'}; font-size:0.95rem;">${o.barcode}</strong>
                    <span class="badge ${statusClass}" style="font-size:0.7rem;">${statusLabel}</span>
                  </div>
                  <div style="font-size:0.88rem; font-weight:700; color:var(--text-primary); margin-bottom:2px;">${p.name}</div>
                  <div style="font-size:0.75rem; color:var(--text-muted); display:flex; justify-content:space-between;">
                    <span>${o.testsRequested.length} فحص مطلوب</span>
                    <span>${new Date(o.createdAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        </div>

        <!-- منطقة إدخال النتائج والمراجعة الطبية -->
        <div class="card">
          ${!currentOrder ? `
            <div style="text-align:center; padding:50px; color:var(--text-muted);">
              يرجى اختيار عينة من القائمة لبدء إدخال النتائج.
            </div>
          ` : `
            <!-- شريط معلومات العينة والمريض -->
            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--border-color); padding-bottom:16px; margin-bottom:20px; flex-wrap:wrap; gap:12px;">
              <div>
                <div style="display:flex; align-items:center; gap:10px;">
                  <h3 style="font-size:1.25rem; font-weight:800; color:var(--text-primary);">${currentPatient.name}</h3>
                  <span class="badge ${currentOrder.status === 'validated' ? 'badge-success' : (currentOrder.status === 'completed' ? 'badge-info' : 'badge-pending')}" style="font-size:0.82rem;">
                    ${currentOrder.status === 'validated' ? 'معتمد رسمياً ✓' : (currentOrder.status === 'completed' ? 'تم الرصد (بانتظار الاعتماد)' : 'قيد فحص العينة')}
                  </span>
                </div>
                <div style="font-size:0.82rem; color:var(--text-muted); margin-top:4px;">
                  السن: <strong>${currentPatient.age} سنة</strong> | النوع: <strong>${currentPatient.gender === 'male' ? 'ذكر' : 'أنثى'}</strong> | كود العينة: <strong style="font-family:var(--font-mono); color:var(--primary);">${currentOrder.barcode}</strong> | الطبيب: <strong>${currentPatient.doctor}</strong>
                </div>
              </div>

              <div style="display:flex; gap:8px;">
                <button id="btn-quick-view-report" class="btn btn-outline btn-sm">
                  <i data-lucide="printer"></i>
                  <span>معاينة التقرير الرسمي</span>
                </button>
              </div>
            </div>

            <!-- نموذج رصد النتائج مقسمة لكل تحليل -->
            <form id="lab-results-form">
              <div id="tests-entry-container" style="display:flex; flex-direction:column; gap:24px;">
                ${currentOrder.testsRequested.map(testId => {
                  const testObj = window.store.state.tests.find(t => t.id === testId);
                  if (!testObj) return '';

                  const existingTestResults = currentOrder.results[testId] || {};

                  return `
                    <div class="test-entry-block" style="border:1px solid var(--border-color); border-radius:var(--radius-md); overflow:hidden;">
                      <div style="background-color:var(--bg-tertiary); padding:10px 16px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                        <div>
                          <div style="font-weight:800; font-size:0.95rem; color:var(--primary);">
                            ${testObj.nameAr} - <span style="font-size:0.85rem; color:var(--text-secondary); font-family:var(--font-sans);">${testObj.nameEn} (${testObj.code})</span>
                          </div>
                          ${testObj.tube ? `<div style="font-size:0.75rem; color:var(--text-muted); margin-top:2px;">🧪 أنبوبة السحب: <strong style="color:var(--text-primary);">${testObj.tube}</strong></div>` : ''}
                        </div>
                        <div style="display:flex; align-items:center; gap:10px;">
                          <label style="display:inline-flex; align-items:center; gap:5px; font-size:0.78rem; color:var(--danger); cursor:pointer;">
                            <input type="checkbox" class="chk-not-performed" data-test-id="${testId}" ${Object.values(currentOrder.resultMeta?.[testId] || {}).some(m => m.isNotPerformed) ? 'checked' : ''} ${currentOrder.status === 'validated' ? 'disabled' : ''} />
                            <span>لم يُجرَ / ملغي</span>
                          </label>
                          <span class="badge badge-info" style="font-size:0.75rem;">${testObj.category}</span>
                        </div>
                      </div>
                      <div class="not-performed-reason-box" id="np-reason-box-${testId}" style="display:${Object.values(currentOrder.resultMeta?.[testId] || {}).some(m => m.isNotPerformed) ? 'block' : 'none'}; padding:8px 16px; background:rgba(239,68,68,0.06); border-bottom:1px solid var(--border-color);">
                        <input type="text" class="form-control np-reason-input" data-test-id="${testId}" placeholder="سبب الإلغاء / عدم إجراء الفحص (إجباري)..." value="${Object.values(currentOrder.resultMeta?.[testId] || {}).find(m => m.isNotPerformed)?.notPerformedReason || ''}" ${currentOrder.status === 'validated' ? 'disabled' : ''} style="font-size:0.82rem;" />
                      </div>

                      <div style="padding:14px 16px;">
                        <table style="width:100%; border-collapse:collapse;">
                          <thead>
                            <tr style="font-size:0.82rem; color:var(--text-secondary); border-bottom:1px solid var(--border-color);">
                              <th style="padding:8px 6px; text-align:right;">المتغير (Parameter)</th>
                              <th style="padding:8px 6px; text-align:right; width:190px;">النتيجة المرصودة</th>
                              <th style="padding:8px 6px; text-align:right; width:110px;">الوحدة (Unit)</th>
                              <th style="padding:8px 6px; text-align:right; width:170px;">المدى الطبيعي</th>
                              <th style="padding:8px 6px; text-align:center; width:150px;">التقييم الفوري (Flag)</th>
                            </tr>
                          </thead>
                          <tbody>
                            ${(testObj.parameters && testObj.parameters.length > 0 ? testObj.parameters : [{ key: 'result', name: testObj.nameAr, unit: '' }]).map(param => {
                              const rType = testObj.resultType || testObj.result_type || 'numeric';
                              const normalChoice = testObj.normalChoice || testObj.normal_choice || 'سلبي';
                              const choiceOpts = testObj.choiceOptions || ['سلبي', 'إيجابي', 'أثر', '+1', '+2', '+3'];
                              const customRanges = (testObj.referenceRanges || []).filter(r => r.param_key === param.key);
                              const range = window.LabRanges.selectReferenceRange(param, currentPatient || {}, customRanges);
                              const val = existingTestResults[param.key] !== undefined ? existingTestResults[param.key] : '';
                              const meta = (currentOrder.resultMeta?.[testId]?.[param.key]) || {};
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
                              const formattedRange = window.LabRanges.formatRangeText(range.min, range.max, '', rType, normalChoice);

                              let inputHtml = '';
                              if (rType === 'culture') {
                                let cData = { organism: '', colonyCount: '', antibiotics: {} };
                                try {
                                  if (val && typeof val === 'string' && val.startsWith('{')) cData = JSON.parse(val);
                                } catch (_) {}
                                const abList = ['Amoxicillin/Clavulanate', 'Ciprofloxacin', 'Ceftriaxone', 'Amikacin', 'Gentamicin', 'Nitrofurantoin', 'Trimethoprim/Sulfa', 'Meropenem'];
                                const disAttr = (currentOrder.status === 'validated' || meta.isNotPerformed) ? 'disabled' : '';
                                inputHtml = `
                                  <div class="culture-editor" data-test-id="${testId}" data-param-key="${param.key}" style="display:flex; flex-direction:column; gap:8px; min-width:260px;">
                                    <input type="hidden" class="result-input-field" data-test-id="${testId}" data-param-key="${param.key}" data-result-type="culture" value="${String(val || '').replace(/"/g, '&quot;')}" />
                                    <input type="text" class="form-control culture-organism" placeholder="الميكروب المعزول (مثال: E. coli أو No Growth)" value="${(cData.organism || '').replace(/"/g, '&quot;')}" ${disAttr} style="font-size:0.84rem;" />
                                    <input type="text" class="form-control culture-colony" placeholder="العد البكتيري (مثال: > 100,000 CFU/mL)" value="${(cData.colonyCount || '').replace(/"/g, '&quot;')}" ${disAttr} style="font-size:0.82rem;" />
                                    <div style="display:grid; grid-template-columns:1fr 1fr; gap:4px; background:var(--bg-tertiary); padding:6px; border-radius:6px;">
                                      ${abList.map(ab => {
                                        const cur = (cData.antibiotics && cData.antibiotics[ab]) || '';
                                        return `
                                          <div style="display:flex; align-items:center; justify-content:space-between; gap:4px; font-size:0.75rem;">
                                            <span dir="ltr" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${ab}</span>
                                            <select class="form-control culture-ab" data-ab="${ab}" ${disAttr} style="width:62px; padding:2px 4px; font-size:0.75rem;">
                                              <option value="">-</option>
                                              <option value="S" ${cur === 'S' ? 'selected' : ''}>S</option>
                                              <option value="I" ${cur === 'I' ? 'selected' : ''}>I</option>
                                              <option value="R" ${cur === 'R' ? 'selected' : ''}>R</option>
                                            </select>
                                          </div>
                                        `;
                                      }).join('')}
                                    </div>
                                  </div>
                                `;
                              } else if (rType === 'choice') {
                                inputHtml = `
                                  <select class="form-control result-input-field"
                                          data-test-id="${testId}" data-param-key="${param.key}"
                                          data-result-type="choice" data-normal-choice="${normalChoice}"
                                          ${currentOrder.status === 'validated' || meta.isNotPerformed ? 'disabled' : ''}>
                                    <option value="">-- اختر النتيجة --</option>
                                    ${choiceOpts.map(opt => `<option value="${opt}" ${String(val) === String(opt) ? 'selected' : ''}>${opt}</option>`).join('')}
                                  </select>
                                `;
                              } else if (rType === 'text') {
                                inputHtml = `
                                  <textarea class="form-control result-input-field" rows="2"
                                            data-test-id="${testId}" data-param-key="${param.key}"
                                            data-result-type="text"
                                            ${currentOrder.status === 'validated' || meta.isNotPerformed ? 'disabled' : ''}
                                            placeholder="اكتب النتيجة النصية...">${val}</textarea>
                                `;
                              } else {
                                inputHtml = `
                                  <input type="number" step="any" dir="ltr"
                                         class="form-control result-input-field ${evaluation.isAbnormal ? (evaluation.status.includes('HIGH') ? 'input-high' : 'input-low') : ''}"
                                         data-test-id="${testId}" data-param-key="${param.key}"
                                         data-result-type="numeric"
                                         data-param-name="${param.name}"
                                         data-min="${range.min !== null && range.min !== undefined ? range.min : ''}"
                                         data-max="${range.max !== null && range.max !== undefined ? range.max : ''}"
                                         data-plausible-min="${param.plausibleMin !== null && param.plausibleMin !== undefined ? param.plausibleMin : ''}"
                                         data-plausible-max="${param.plausibleMax !== null && param.plausibleMax !== undefined ? param.plausibleMax : ''}"
                                         data-critical-low="${param.criticalLow !== null && param.criticalLow !== undefined ? param.criticalLow : ''}"
                                         data-critical-high="${param.criticalHigh !== null && param.criticalHigh !== undefined ? param.criticalHigh : ''}"
                                         value="${val}"
                                         ${currentOrder.status === 'validated' || meta.isNotPerformed ? 'disabled' : ''}
                                         placeholder="القيمة..."
                                         style="font-family:var(--font-mono); font-weight:700; font-size:1rem; padding:6px 10px; unicode-bidi:isolate;" />
                                `;
                              }

                              return `
                                <tr style="border-bottom:1px solid var(--border-color);">
                                  <td style="padding:10px 6px;">
                                    <strong style="font-size:0.9rem;">${param.name}</strong>
                                    <small style="display:block; color:var(--text-muted); font-size:0.75rem;">${param.key.toUpperCase()}</small>
                                  </td>
                                  <td style="padding:10px 6px;">${inputHtml}</td>
                                  <td style="padding:10px 6px; font-family:var(--font-mono); font-size:0.85rem; color:var(--text-secondary);">
                                    <bdi dir="ltr" style="unicode-bidi:isolate;">${param.unit || '-'}</bdi>
                                  </td>
                                  <td style="padding:10px 6px; font-size:0.85rem; color:var(--text-muted);">
                                    <bdi dir="ltr" style="unicode-bidi:isolate;">${formattedRange || '-'}</bdi>
                                    ${rType === 'numeric' ? `<small style="display:block; color:var(--primary); font-size:0.7rem;">المدى: ${range.source}</small>` : ''}
                                  </td>
                                  <td style="padding:10px 6px; text-align:center;" id="flag-cell-${testId}-${param.key}">
                                    <span class="${evaluation.cssClass}" style="font-size:0.82rem;">
                                      ${evaluation.label}
                                    </span>
                                  </td>
                                </tr>
                              `;
                            }).join("")}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  `;
                }).join("")}
              </div>

              <!-- الملاحظات الطبية وقسم الاعتماد -->
              <div style="margin-top:24px; background-color:var(--bg-tertiary); padding:18px; border-radius:var(--radius-lg); border:1px solid var(--border-color);">
                <div class="form-group" style="margin-bottom:16px;">
                  <label class="form-label" style="font-weight:700;">
                    <i data-lucide="file-text" style="width:16px;height:16px; display:inline-block; vertical-align:middle;"></i>
                    ملاحظات الطبيب الاستشاري ومدير المعمل (تظهر بالتقرير المطبوع):
                  </label>
                  <textarea id="lab-doctor-notes" class="form-control" rows="2" 
                            placeholder="اكتب أي تعليقات تشخيصية إضافية موجهة للطبيب المعالج أو المريض..."
                            ${currentOrder.status === 'validated' ? 'disabled' : ''}>${currentOrder.doctorNotes || ''}</textarea>
                </div>

                ${currentOrder.status === 'validated' ? `
                  <div style="display:flex; justify-content:space-between; align-items:center; background-color:var(--success-light); padding:12px 18px; border-radius:var(--radius-md); border:1px solid var(--success);">
                    <div style="display:flex; align-items:center; gap:10px; color:var(--success-text);">
                      <i data-lucide="shield-check" style="width:24px;height:24px;"></i>
                      <div>
                        <strong>تم اعتماد النتيجة رسمياً من مدير المعمل:</strong>
                        <div style="font-size:0.82rem;">${currentOrder.validatedBy} في ${new Date(currentOrder.validatedAt).toLocaleString('ar-EG')}</div>
                      </div>
                    </div>
                    <div style="display:flex; gap:10px;">
                      ${window.store.hasPermission("validate_results") ? `
                        <button type="button" id="btn-unvalidate-order" class="btn btn-outline btn-sm" style="color:var(--danger); border-color:var(--danger);">
                          <i data-lucide="unlock"></i>
                          <span>فك الاعتماد للتعديل</span>
                        </button>
                      ` : ''}
                      <button type="button" id="btn-view-validated-report" class="btn btn-success btn-sm">
                        <i data-lucide="printer"></i>
                        <span>طباعة التقرير المعتمد (A4)</span>
                      </button>
                    </div>
                  </div>
                ` : `
                  <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
                    <button type="button" id="btn-save-draft" class="btn btn-outline">
                      <i data-lucide="save"></i>
                      <span>حفظ النتائج مؤقتاً (مسودة)</span>
                    </button>

                    ${window.store.hasPermission("validate_results") ? `
                      <button type="button" id="btn-approve-validate" class="btn btn-primary btn-lg" style="box-shadow:0 4px 14px var(--primary-glow);">
                        <i data-lucide="check-check"></i>
                        <span>اعتماد النتيجة رسمياً وقفل التقرير (Approve)</span>
                      </button>
                    ` : `
                      <button type="button" class="btn btn-outline" disabled title="خاص بمدير المختبر فقط" style="opacity:0.65; cursor:not-allowed;">
                        <i data-lucide="lock"></i>
                        <span>اعتماد النتيجة (مقتصر على مدير المختبر)</span>
                      </button>
                    `}
                  </div>
                `}
              </div>
            </form>
          `}
        </div>
      </div>
    `;

    if (window.lucide) window.lucide.createIcons();

    this.initEventListeners(currentOrder);
  },

  initEventListeners(currentOrder) {
    const container = document.getElementById("view-results");
    if (!container) return;

    // فلترة وبحث قائمة العينات
    const searchInput = document.getElementById("order-search-filter");
    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        const term = e.target.value.toLowerCase().trim();
        container.querySelectorAll(".order-list-card").forEach(card => {
          const text = card.getAttribute("data-search");
          card.style.display = text.includes(term) ? "" : "none";
        });
      });
    }

    // التنقل بين العينات بالنقر عليها
    container.querySelectorAll(".order-list-card").forEach(card => {
      card.addEventListener("click", () => {
        const orderId = card.getAttribute("data-order-id");
        window.store.setView("results", orderId);
      });
    });

    if (!currentOrder) return;

    // تفعيل / إلغاء خيار "لم يُجرَ" للتحليل
    container.querySelectorAll(".chk-not-performed").forEach(chk => {
      chk.addEventListener("change", () => {
        const tId = chk.getAttribute("data-test-id");
        const box = document.getElementById(`np-reason-box-${tId}`);
        if (box) box.style.display = chk.checked ? "block" : "none";
        container.querySelectorAll(`.result-input-field[data-test-id="${tId}"]`).forEach(inp => {
          inp.disabled = chk.checked;
        });
      });
    });

    const updateFlagForInput = (input) => {
      const testId = input.getAttribute("data-test-id");
      const paramKey = input.getAttribute("data-param-key");
      const rType = input.getAttribute("data-result-type") || "numeric";
      const normalChoice = input.getAttribute("data-normal-choice") || "سلبي";
      const min = input.getAttribute("data-min") !== "" ? parseFloat(input.getAttribute("data-min")) : undefined;
      const max = input.getAttribute("data-max") !== "" ? parseFloat(input.getAttribute("data-max")) : undefined;
      const cLow = input.getAttribute("data-critical-low") !== "" ? parseFloat(input.getAttribute("data-critical-low")) : null;
      const cHigh = input.getAttribute("data-critical-high") !== "" ? parseFloat(input.getAttribute("data-critical-high")) : null;
      const val = input.value;

      const evalResult = window.LabRanges.evaluateResult({ value: val, min, max, criticalLow: cLow, criticalHigh: cHigh, resultType: rType, normalChoice });

      const flagCell = document.getElementById(`flag-cell-${testId}-${paramKey}`);
      if (flagCell) {
        flagCell.innerHTML = `<span class="${evalResult.cssClass}" style="font-size:0.82rem;">${evalResult.label}</span>`;
      }
    };

    const runLiveFormulas = () => {
      if (!window.LabFormulas) return;
      const currentMap = {};
      container.querySelectorAll(".result-input-field").forEach(inp => {
        const tId = inp.getAttribute("data-test-id");
        const pKey = inp.getAttribute("data-param-key");
        if (!currentMap[tId]) currentMap[tId] = {};
        if (inp.value.trim() !== "") currentMap[tId][pKey] = inp.value.trim();
      });
      const computed = window.LabFormulas.computeAll(currentMap, window.store.state.settings || {});
      for (const [tId, pMap] of Object.entries(computed)) {
        for (const [pKey, obj] of Object.entries(pMap)) {
          const targetInp = container.querySelector(`.result-input-field[data-test-id="${tId}"][data-param-key="${pKey}"]`);
          if (targetInp && targetInp.dataset.manualOverride !== "true") {
            if (obj.value !== null && obj.value !== undefined && obj.value !== '-') {
              targetInp.value = obj.value;
              updateFlagForInput(targetInp);
            } else if (obj.value === '-') {
              targetInp.value = '';
              updateFlagForInput(targetInp);
            }
          }
        }
      }
    };

    // ربط محرر المزرعة والحساسية (Culture & Sensitivity)
    container.querySelectorAll(".culture-editor").forEach(ed => {
      const syncCulture = () => {
        const org = ed.querySelector(".culture-organism")?.value.trim() || '';
        const col = ed.querySelector(".culture-colony")?.value.trim() || '';
        const abs = {};
        ed.querySelectorAll(".culture-ab").forEach(sel => {
          if (sel.value) abs[sel.getAttribute("data-ab")] = sel.value;
        });
        const hidden = ed.querySelector(".result-input-field");
        if (hidden) {
          hidden.value = (org || col || Object.keys(abs).length > 0)
            ? JSON.stringify({ organism: org, colonyCount: col, antibiotics: abs })
            : '';
        }
      };
      ed.querySelectorAll(".culture-organism, .culture-colony").forEach(i => i.addEventListener("input", syncCulture));
      ed.querySelectorAll(".culture-ab").forEach(s => s.addEventListener("change", syncCulture));
    });

    // تقييم مباشر للنتائج وحساب المعادلات التلقائية عند الكتابة أو الاختيار
    const calcKeys = new Set(['eag', 'vldl', 'ldl', 'chol_hdl', 'inr', 'mcv', 'mch', 'mchc']);
    container.querySelectorAll(".result-input-field").forEach(input => {
      const eventName = input.tagName === "SELECT" ? "change" : "input";
      input.addEventListener(eventName, () => {
        const pKey = input.getAttribute("data-param-key");
        if (calcKeys.has(pKey)) {
          input.dataset.manualOverride = "true";
        }
        updateFlagForInput(input);
        if (!calcKeys.has(pKey)) {
          runLiveFormulas();
        }
      });
    });

    // جمع كافة النتائج والبيانات الوصفية من النموذج
    const collectResultsFromUI = () => {
      const results = {};
      const resultMeta = {};
      const impossibleWarnings = [];
      const criticalHits = [];

      // التحقق من أسباب "لم يُجرَ"
      const npTests = new Map();
      container.querySelectorAll(".chk-not-performed").forEach(chk => {
        if (chk.checked) {
          const tId = chk.getAttribute("data-test-id");
          const reasonInp = container.querySelector(`.np-reason-input[data-test-id="${tId}"]`);
          const reason = (reasonInp?.value || "").trim();
          npTests.set(tId, reason);
        }
      });

      container.querySelectorAll(".result-input-field").forEach(input => {
        const testId = input.getAttribute("data-test-id");
        const paramKey = input.getAttribute("data-param-key");
        const rType = input.getAttribute("data-result-type") || "numeric";
        const val = input.value.trim();

        if (!results[testId]) results[testId] = {};
        if (!resultMeta[testId]) resultMeta[testId] = {};

        if (npTests.has(testId)) {
          resultMeta[testId][paramKey] = {
            isNotPerformed: true,
            notPerformedReason: npTests.get(testId)
          };
        } else if (val !== "") {
          results[testId][paramKey] = rType === "numeric" ? parseFloat(val) : val;
          if (rType === "numeric") {
            const num = parseFloat(val);
            const pName = input.getAttribute("data-param-name") || paramKey;
            const pMinAttr = input.getAttribute("data-plausible-min");
            const pMaxAttr = input.getAttribute("data-plausible-max");
            const pMin = pMinAttr !== "" && pMinAttr !== null ? parseFloat(pMinAttr) : null;
            const pMax = pMaxAttr !== "" && pMaxAttr !== null ? parseFloat(pMaxAttr) : null;
            if ((pMin !== null && num < pMin) || (pMax !== null && num > pMax)) {
              impossibleWarnings.push(`${pName}: ${num} (الحدود المعقولة: ${pMin ?? '-'} إلى ${pMax ?? '-'})`);
            }

            const cLowAttr = input.getAttribute("data-critical-low");
            const cHighAttr = input.getAttribute("data-critical-high");
            const cLow = cLowAttr !== "" && cLowAttr !== null ? parseFloat(cLowAttr) : null;
            const cHigh = cHighAttr !== "" && cHighAttr !== null ? parseFloat(cHighAttr) : null;
            if ((cLow !== null && num <= cLow) || (cHigh !== null && num >= cHigh)) {
              criticalHits.push({ testId, paramKey, label: `${pName}: ${num}` });
            }
          }
        }
      });

      const doctorNotes = document.getElementById("lab-doctor-notes") ? document.getElementById("lab-doctor-notes").value : "";
      return { results, resultMeta, doctorNotes, npTests, impossibleWarnings, criticalHits };
    };

    const confirmCriticalValues = (criticalHits, resultMeta) => {
      if (!criticalHits || criticalHits.length === 0) return Promise.resolve(true);
      return new Promise((resolve) => {
        const modalTitle = document.getElementById("modal-title");
        const modalBody = document.getElementById("modal-body");
        const modalFooter = document.getElementById("modal-footer");
        modalTitle.innerHTML = `<i data-lucide="siren" style="color:var(--danger);"></i> تنبيه قيم حرجة تستدعي الإبلاغ الفوري!`;
        modalBody.innerHTML = `
          <div style="background:var(--danger-light); border:2px solid var(--danger); padding:14px; border-radius:var(--radius-md); color:var(--danger-text);">
            <strong>القيم التالية خارج الحدود الحرجة (Critical Values):</strong>
            <ul style="margin:8px 0; padding-right:18px;">
              ${criticalHits.map(c => `<li><strong>${c.label}</strong></li>`).join('')}
            </ul>
            <div class="form-group" style="margin-top:10px;">
              <label class="form-label" style="color:var(--danger-text);">تم إبلاغ الطبيب / المريض (الاسم إجباري) *</label>
              <input type="text" id="critical-notified-to-input" class="form-control" placeholder="مثال: د. طارق العوضي / المريض هاتفياً" required />
            </div>
          </div>
        `;
        modalFooter.innerHTML = `
          <button type="button" id="btn-confirm-critical" class="btn btn-danger btn-sm">تأكيد الإبلاغ وحفظ النتيجة الحرجة</button>
          <button type="button" id="btn-cancel-critical" class="btn btn-outline btn-sm">إلغاء</button>
        `;
        if (window.lucide) window.lucide.createIcons();
        window.app.openModal();

        document.getElementById("btn-confirm-critical").onclick = () => {
          const notifiedTo = (document.getElementById("critical-notified-to-input")?.value || "").trim();
          if (!notifiedTo) {
            window.app.showToast("يرجى كتابة اسم الشخص الذي تم إبلاغه بالقيمة الحرجة", "error");
            return;
          }
          const nowIso = new Date().toISOString();
          criticalHits.forEach(hit => {
            if (!resultMeta[hit.testId]) resultMeta[hit.testId] = {};
            if (!resultMeta[hit.testId][hit.paramKey]) resultMeta[hit.testId][hit.paramKey] = {};
            resultMeta[hit.testId][hit.paramKey].criticalNotifiedTo = notifiedTo;
            resultMeta[hit.testId][hit.paramKey].criticalNotifiedAt = nowIso;
          });
          window.app.closeModal();
          resolve(true);
        };
        document.getElementById("btn-cancel-critical").onclick = () => {
          window.app.closeModal();
          resolve(false);
        };
      });
    };

    const confirmImpossibleValues = (warnings) => {
      if (warnings.length === 0) return Promise.resolve({ ok: true, reason: "" });
      return new Promise((resolve) => {
        const modalTitle = document.getElementById("modal-title");
        const modalBody = document.getElementById("modal-body");
        const modalFooter = document.getElementById("modal-footer");
        modalTitle.innerHTML = `<i data-lucide="alert-octagon" style="color:var(--danger);"></i> تحذير: قيم خارج الحدود المعقولة`;
        modalBody.innerHTML = `
          <div style="background:var(--danger-light); border:2px solid var(--danger); padding:14px; border-radius:var(--radius-md); color:var(--danger-text);">
            <strong>تم رصد قيم تبدو غير منطقية / مستحيلة سريرياً:</strong>
            <ul style="margin:8px 0; padding-right:18px;">
              ${warnings.map(w => `<li>${w}</li>`).join('')}
            </ul>
            <p style="font-size:0.85rem; margin-top:8px;">إذا كانت النتيجة حقيقية ومؤكدة، اضغط تأكيد وسيتم تسجيل ذلك في سجل التدقيق.</p>
          </div>
        `;
        modalFooter.innerHTML = `
          <button type="button" id="btn-confirm-impossible" class="btn btn-danger btn-sm">تأكيد صحة القيم وحفظها</button>
          <button type="button" id="btn-cancel-impossible" class="btn btn-outline btn-sm">رجوع للتصحيح</button>
        `;
        if (window.lucide) window.lucide.createIcons();
        window.app.openModal();

        document.getElementById("btn-confirm-impossible").onclick = () => {
          window.app.closeModal();
          resolve({ ok: true, reason: `تأكيد قيمة خارج الحدود المعقولة: ${warnings.join(' | ')}` });
        };
        document.getElementById("btn-cancel-impossible").onclick = () => {
          window.app.closeModal();
          resolve({ ok: false, reason: "" });
        };
      });
    };

    // حفظ المسودة (يُسمح بالحقول الفارغة)
    const btnDraft = document.getElementById("btn-save-draft");
    if (btnDraft) {
      btnDraft.addEventListener("click", async () => {
        const { results, resultMeta, doctorNotes, npTests, impossibleWarnings, criticalHits } = collectResultsFromUI();
        for (const [tId, r] of npTests.entries()) {
          if (!r) {
            window.app.showToast("يرجى كتابة سبب عدم إجراء التحليل المحدد بـ (لم يُجرَ)", "error");
            return;
          }
        }
        const check = await confirmImpossibleValues(impossibleWarnings);
        if (!check.ok) return;
        const critOk = await confirmCriticalValues(criticalHits, resultMeta);
        if (!critOk) return;

        try {
          await window.store.updateOrderResults(currentOrder.id, results, doctorNotes, resultMeta, check.reason);
          window.app.showToast("تم حفظ النتائج كمسودة بنجاح", "success");
          this.render();
        } catch (err) {
          window.app.showToast(err.message, "error");
        }
      });
    }

    // اعتماد النتيجة رسمياً
    const btnApprove = document.getElementById("btn-approve-validate");
    if (btnApprove) {
      btnApprove.addEventListener("click", async () => {
        const { results, resultMeta, doctorNotes, npTests, impossibleWarnings, criticalHits } = collectResultsFromUI();
        for (const [tId, r] of npTests.entries()) {
          if (!r) {
            window.app.showToast("يرجى كتابة سبب عدم إجراء التحليل المحدد بـ (لم يُجرَ)", "error");
            return;
          }
        }
        const check = await confirmImpossibleValues(impossibleWarnings);
        if (!check.ok) return;
        const critOk = await confirmCriticalValues(criticalHits, resultMeta);
        if (!critOk) return;

        try {
          await window.store.updateOrderResults(currentOrder.id, results, doctorNotes, resultMeta, check.reason);
          await window.store.validateOrder(currentOrder.id);
          window.app.showToast(`تم اعتماد التقرير الطبي رسمياً بواسطة ${window.store.getCurrentUser().name}`, "success");
          this.render();
        } catch (err) {
          window.app.showToast(err.message, "error");
        }
      });
    }

    // فك الاعتماد للتعديل (يتطلب سبب مكتوب)
    const btnUnvalidate = document.getElementById("btn-unvalidate-order");
    if (btnUnvalidate) {
      btnUnvalidate.addEventListener("click", async () => {
        const reason = prompt("يرجى كتابة سبب فك اعتماد التقرير الطبي (إجباري للتسجيل في سجل التدقيق):");
        if (reason === null) return;
        try {
          await window.store.unvalidateOrder(currentOrder.id, reason);
          window.app.showToast("تم فك الاعتماد وأصبح التقرير متاحاً للتعديل", "info");
          this.render();
        } catch (err) {
          window.app.showToast(err.message, "error");
        }
      });
    }

    // زر الانتقال للمعاينة والطباعة
    const btnViewReport = document.getElementById("btn-quick-view-report");
    if (btnViewReport) {
      btnViewReport.addEventListener("click", () => {
        window.store.setView("medical-report", currentOrder.id);
      });
    }

    const btnViewValidatedReport = document.getElementById("btn-view-validated-report");
    if (btnViewValidatedReport) {
      btnViewValidatedReport.addEventListener("click", () => {
        window.store.setView("medical-report", currentOrder.id);
      });
    }
  }
};
