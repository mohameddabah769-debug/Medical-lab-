/**
 * نظام إدارة المختبرات الطبية - LabCore Pro
 * موديول إعدادات المعمل وهوية المنشأة (Lab Settings Component)
 */

window.SettingsComponent = {
  render() {
    const container = document.getElementById("view-settings");
    if (!container) return;

    const lab = window.store.state.labProfile || {};

    container.innerHTML = `
      <div class="card" style="max-width:900px; margin:0 auto;">
        <div class="card-header">
          <div class="card-title">
            <i data-lucide="settings"></i>
            <span>إعدادات وهوية المختبر الطبي (Lab Profile & Settings)</span>
          </div>
          <span style="font-size:0.85rem; color:var(--text-muted);">
            تظهر هذه البيانات تلقائياً في ترويسة التقارير الرسمية A4 والإيصالات
          </span>
        </div>

        <form id="lab-settings-form">
          <div class="form-grid">
            <div class="form-group" style="grid-column: span 2;">
              <label class="form-label">اسم المختبر باللغة العربية *</label>
              <input type="text" id="setting-lab-name-ar" class="form-control" value="${lab.nameAr || ''}" required placeholder="مثال: معمل سيرم للتحاليل الطبية" />
            </div>

            <div class="form-group" style="grid-column: span 2;">
              <label class="form-label">اسم المختبر بالإنجليزية (Lab English Name) *</label>
              <input type="text" id="setting-lab-name-en" class="form-control" value="${lab.nameEn || ''}" required placeholder="مثال: Serum Medical Laboratory" />
            </div>

            <div class="form-group">
              <label class="form-label">رقم ترخيص وزارة الصحة (MOH License) *</label>
              <input type="text" id="setting-license" class="form-control" value="${lab.licenseNo || ''}" required placeholder="MOH-EG-2024-XXXX" />
            </div>

            <div class="form-group">
              <label class="form-label">اسم مدير المختبر / الاستشاري المسؤول *</label>
              <input type="text" id="setting-director-name" class="form-control" value="${lab.directorName || ''}" required placeholder="أ.د أحمد المراغي" />
            </div>

            <div class="form-group">
              <label class="form-label">اللقب والدرجة العلمية لمدير المختبر (اتركه فارغاً لحذفه)</label>
              <input type="text" id="setting-director-title" class="form-control" value="${lab.directorTitle || ''}" placeholder="مثال: استشاري التحاليل الطبية" />
            </div>

            <div class="form-group">
              <label class="form-label">عنوان التوقيع في التقرير (اتركه فارغاً لحذفه)</label>
              <input type="text" id="setting-signature-heading" class="form-control" value="${lab.signatureHeading || ''}" placeholder="مثال: مدير المعمل (أو اتركه فارغاً)" />
            </div>

            <div class="form-group">
              <label class="form-label">أرقام هواتف المعمل والواتساب *</label>
              <input type="text" id="setting-phone" class="form-control" value="${lab.phone || ''}" required placeholder="010xxxxxxx - 02xxxxxxx" />
            </div>

            <div class="form-group">
              <label class="form-label">البريد الإلكتروني الرسمي للمعمل</label>
              <input type="email" id="setting-email" class="form-control" value="${lab.email || ''}" placeholder="info@lab.com" />
            </div>

            <div class="form-group" style="grid-column: span 2;">
              <label class="form-label">العنوان والتفاصيل الجغرافية *</label>
              <input type="text" id="setting-address" class="form-control" value="${lab.address || ''}" required placeholder="المحافظة - المدينة - الشارع - البرج الطبي" />
            </div>

            <div class="form-group" style="grid-column: span 2;">
              <label class="form-label">نص التذييل والملاحظة القانونية (تظهر أسفل التقرير A4)</label>
              <textarea id="setting-footer-notice" class="form-control" rows="2" placeholder="النتائج معتمدة إلكترونياً ومطابقة لمعايير الجودة...">${lab.footerNotice || ''}</textarea>
            </div>

            <div class="form-group">
              <label class="form-label">مهلة الخروج التلقائي عند عدم النشاط (بالدقائق)</label>
              <input type="number" id="setting-inactivity-mins" class="form-control" min="5" max="480" value="${window.store.state.settings?.inactivityTimeoutMinutes || 30}" />
            </div>

            <div class="form-group">
              <label class="form-label">أقصى نسبة خصم مسموحة لموظف الاستقبال (%)</label>
              <input type="number" id="setting-max-discount" class="form-control" min="0" max="100" value="${window.store.state.settings?.maxDiscountPercent ?? 25}" />
            </div>
          </div>

          <div style="margin-top:24px; display:flex; justify-content:flex-end; gap:12px; border-top:1px solid var(--border-color); padding-top:18px;">
            <button type="submit" class="btn btn-primary btn-lg" style="box-shadow:0 4px 12px var(--primary-glow);">
              <i data-lucide="save"></i>
              <span>حفظ الإعدادات وتحديث كافة الترويسات</span>
            </button>
          </div>
        </form>

        <!-- قسم الأمان وتغيير كلمة المرور -->
        <div class="card" style="margin-top:20px; border:1px solid var(--border-color);">
          <div class="card-header">
            <div class="card-title"><i data-lucide="key-round"></i><span>الأمان وتغيير كلمة المرور لحسابك الحالي</span></div>
          </div>
          <form id="change-own-password-form" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:12px; align-items:end;">
            <div class="form-group" style="margin:0;">
              <label class="form-label">كلمة المرور الحالية *</label>
              <input type="password" id="own-current-pass" class="form-control" required />
            </div>
            <div class="form-group" style="margin:0;">
              <label class="form-label">كلمة المرور الجديدة (6 أحرف فأكثر) *</label>
              <input type="password" id="own-new-pass" class="form-control" minlength="6" required />
            </div>
            <button type="submit" class="btn btn-outline">تحديث كلمة المرور</button>
          </form>
        </div>

        ${window.store.hasPermission('export_data') || window.store.hasPermission('import_data') ? `
        <!-- قسم النسخ الاحتياطي واستيراد البيانات (للمدير فقط) -->
        <div class="card" style="margin-top:20px; border:1.5px solid var(--primary); background:var(--bg-tertiary);">
          <div class="card-header">
            <div class="card-title">
              <i data-lucide="database-backup" style="color:var(--primary);"></i>
              <span>إدارة البيانات والنسخ الاحتياطي والاستيراد</span>
            </div>
            <span class="badge badge-info">للمدير فقط</span>
          </div>

          <div style="display:flex; flex-wrap:wrap; gap:10px; margin-bottom:18px;">
            <button type="button" id="btn-settings-export-json" class="btn btn-primary btn-sm">
              <i data-lucide="download"></i>
              <span>تصدير نسخة احتياطية (JSON)</span>
            </button>
            <button type="button" id="btn-settings-db-snapshot" class="btn btn-outline btn-sm">
              <i data-lucide="hard-drive-download"></i>
              <span>أخذ نسخة قاعدة بيانات فورية (SQLite)</span>
            </button>
          </div>

          <div style="border-top:1px dashed var(--border-color); padding-top:16px;">
            <h4 style="margin:0 0 8px; font-size:0.95rem;">أداة استيراد النسخة الاحتياطية (النظام القديم أو الجديد)</h4>
            <p style="font-size:0.82rem; color:var(--text-muted); margin-bottom:12px;">
              اختر ملف JSON لعرض معاينة الأعداد والتحقق من سلامة الملف قبل الكتابة في قاعدة البيانات.
            </p>
            <div style="display:flex; flex-wrap:wrap; gap:10px; align-items:center;">
              <input type="file" id="settings-import-file" accept=".json" class="form-control" style="max-width:340px;" />
              <button type="button" id="btn-settings-preview-import" class="btn btn-outline btn-sm">فحص ومعاينة الملف</button>
            </div>
            <div id="import-preview-box" style="margin-top:14px;"></div>
          </div>

          <div style="border-top:1px dashed var(--danger); padding-top:16px; margin-top:18px;">
            <h4 style="margin:0 0 8px; font-size:0.95rem; color:var(--danger);">تصفير بيانات التجربة (ابدأ من الصفر)</h4>
            <p style="font-size:0.82rem; color:var(--text-muted); margin-bottom:10px;">
              يمسح فقط بيانات المرضى والطلبات والنتائج والمصروفات مع الإبقاء على دليل التحاليل والباقات والمستخدمين والإعدادات.
            </p>
            <div style="display:flex; flex-wrap:wrap; gap:10px; align-items:center;">
              <input type="text" id="reset-clinical-confirm-text" class="form-control" placeholder='اكتب: ابدأ من الصفر' style="max-width:220px;" />
              <button type="button" id="btn-settings-reset-clinical" class="btn btn-danger btn-sm">ابدأ من الصفر</button>
            </div>
          </div>
        </div>
        ` : ''}

        <!-- بطاقة المعاينة الحية (Live Preview Card) -->
        <div id="lab-live-preview" class="card" style="max-width:900px; margin:20px auto 0; border:2px dashed var(--primary); background:var(--bg-tertiary);">
          <div class="card-header" style="border-bottom:1px solid var(--border-color); padding-bottom:12px; margin-bottom:16px;">
            <div class="card-title">
              <i data-lucide="eye"></i>
              <span>معاينة حية — ترويسة وتذييل التقرير الطبي الرسمي</span>
            </div>
            <span style="font-size:0.78rem; color:var(--primary); font-weight:700; background:rgba(2,132,199,0.1); padding:3px 10px; border-radius:20px;">
              🔴 تتحدث فورياً أثناء الكتابة قبل الحفظ
            </span>
          </div>

          <!-- محاكاة ترويسة التقرير الطبي -->
          <div style="border:2px solid #0284c7; border-radius:10px; padding:18px; background:#ffffff; color:#0f172a; font-family:'Cairo',sans-serif; direction:rtl;">
            <!-- Header -->
            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:3px solid #0284c7; padding-bottom:12px; margin-bottom:12px;">
              <div style="display:flex; align-items:center; gap:14px;">
                <div style="width:50px; height:50px; border-radius:12px; overflow:hidden; background:#fff; border:1px solid #e2e8f0; display:flex; align-items:center; justify-content:center;">
                  <img src="assets/serum-logo.jpg" alt="شعار المعمل" style="width:100%; height:100%; object-fit:cover;" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" />
                  <div style="display:none; width:100%; height:100%; background:linear-gradient(135deg,#0284c7,#0ea5e9); align-items:center; justify-content:center; color:#fff; font-size:22px;">
                    🔬
                  </div>
                </div>
                <div>
                  <div id="preview-lab-name-ar" style="font-size:1.15rem; font-weight:900; color:#0284c7;">${lab.nameAr || 'اسم المختبر بالعربية'}</div>
                  <div id="preview-lab-name-en" style="font-size:0.82rem; color:#334155; font-weight:600;">${lab.nameEn || 'Lab Name in English'}</div>
                  <div id="preview-lab-director" style="font-size:0.75rem; color:#64748b;">مدير المعمل: ${lab.directorName || 'اسم المدير'} — <span id="preview-lab-director-title">${lab.directorTitle || 'الدرجة العلمية'}</span></div>
                </div>
              </div>
              <div style="text-align:left; font-size:0.78rem; color:#475569; border:1px solid #cbd5e1; border-radius:8px; padding:8px 12px; min-width:160px;">
                <div style="margin-bottom:4px;"><strong>📍</strong> <span id="preview-lab-address">${lab.address || 'العنوان'}</span></div>
                <div><strong>📞</strong> <span id="preview-lab-phone">${lab.phone || 'رقم الهاتف'}</span></div>
              </div>
            </div>
            <!-- Sample report body indicator -->
            <div style="background:#f1f5f9; border-radius:6px; padding:10px 14px; font-size:0.78rem; color:#64748b; text-align:center; margin-bottom:12px;">
              [ محتوى التقرير الطبي والنتائج والمعايير المرجعية ]
            </div>
            <!-- Footer -->
            <div style="border-top:2px solid #0284c7; padding-top:10px; display:flex; justify-content:space-between; align-items:center;">
              <div id="preview-lab-footer" style="font-size:0.72rem; color:#64748b; flex:1;">${lab.footerNotice || 'ملاحظة قانونية / تذييل التقرير'}</div>
              <div style="font-size:0.68rem; color:#94a3b8; text-align:left; border-right:1px solid #e2e8f0; padding-right:12px; margin-right:12px;">
                سند لتطوير البرمجيات<br>م/ محمد الدباح
              </div>
            </div>
          </div>
        </div>

        <!-- بطاقة حقوق الملكية الفكرية والجهة المطورة للنظام -->
        <div class="developer-license-card">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:14px; margin-bottom:14px;">
            <div style="display:flex; align-items:center; gap:12px;">
              <div style="width:44px; height:44px; border-radius:10px; background:var(--primary); color:#ffffff; display:flex; align-items:center; justify-content:center; font-size:22px; box-shadow:0 4px 12px var(--primary-glow);">
                <i data-lucide="code-2"></i>
              </div>
              <div>
                <h3 style="margin:0; font-size:1.05rem; font-weight:800; color:var(--text-primary);">
                  سند لتطوير البرمجيات | Sanad Digital 💻
                </h3>
                <div style="font-size:0.8rem; color:var(--primary); font-weight:700; margin-top:2px;">
                  حلول إدارة معامل ومختبرات التحاليل الطبية الذكية
                </div>
              </div>
            </div>

            <div style="background:rgba(16, 185, 129, 0.12); border:1px solid rgba(16, 185, 129, 0.3); border-radius:var(--radius-full); padding:4px 14px; font-size:0.75rem; font-weight:800; color:#10b981; display:flex; align-items:center; gap:6px;">
              <i data-lucide="shield-check" style="width:14px; height:14px;"></i>
              <span>نسخة نظام مرخصة ومحمية برمجياً © 2026</span>
            </div>
          </div>

          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; font-size:0.84rem; background:var(--bg-card); padding:14px 16px; border-radius:var(--radius-md); border:1px solid var(--border-color);">
            <div>
              <span style="color:var(--text-muted); display:block; font-size:0.75rem;">تم التطوير والبرمجة بواسطة:</span>
              <strong style="color:var(--text-primary); font-size:0.92rem;">م/ محمد الدباح</strong>
            </div>
            <div>
              <span style="color:var(--text-muted); display:block; font-size:0.75rem;">للدعم الفني والتراخيص:</span>
              <a href="https://wa.me/201501084747" target="_blank" rel="noopener noreferrer" style="color:#10b981; font-weight:800; text-decoration:none; display:inline-flex; align-items:center; gap:4px; font-family:var(--font-mono);">
                <span>01501084747 📲</span>
                <span style="font-size:0.75rem;">(واتساب / اتصال)</span>
              </a>
            </div>
            <div>
              <span style="color:var(--text-muted); display:block; font-size:0.75rem;">حقوق الطبع والنشر:</span>
              <span style="font-weight:700; color:var(--text-primary);">جميع الحقوق محفوظة ومسجلة</span>
            </div>
          </div>

          <div style="font-size:0.72rem; color:var(--text-muted); margin-top:10px; line-height:1.5;">
            * هذا النظام محمي بموجب قوانين حماية حقوق الملكية الفكرية وحق المؤلف والجرائم المعلوماتية. يُحظر نسخ أو استغلال الأكواد البرمجية أو التصاميم أو إعادة نشرها دون تصريح خطي رسمي من سند لتطوير البرمجيات.
          </div>
        </div>
      </div>
    `;

    if (window.lucide) window.lucide.createIcons();

    this.initEventListeners();
  },

  initEventListeners() {
    const form = document.getElementById("lab-settings-form");
    if (!form) return;

    // ربط الحقول بالمعاينة الحية (Real-time Live Preview)
    const liveFields = [
      'setting-lab-name-ar', 'setting-lab-name-en',
      'setting-director-name', 'setting-director-title',
      'setting-phone', 'setting-address', 'setting-footer-notice'
    ];
    liveFields.forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', () => {
          const preview = {
            nameAr: document.getElementById('setting-lab-name-ar').value,
            nameEn: document.getElementById('setting-lab-name-en').value,
            directorName: document.getElementById('setting-director-name').value,
            directorTitle: document.getElementById('setting-director-title').value,
            phone: document.getElementById('setting-phone').value,
            address: document.getElementById('setting-address').value,
            footerNotice: document.getElementById('setting-footer-notice').value,
          };
          if (window.app && typeof window.app.syncLabProfileUI === 'function') {
            window.app.syncLabProfileUI(preview);
          }
        });
      }
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();

      const updatedProfile = {
        nameAr: document.getElementById("setting-lab-name-ar").value.trim(),
        nameEn: document.getElementById("setting-lab-name-en").value.trim(),
        licenseNo: document.getElementById("setting-license").value.trim(),
        directorName: document.getElementById("setting-director-name").value.trim(),
        directorTitle: document.getElementById("setting-director-title").value.trim(),
        signatureHeading: document.getElementById("setting-signature-heading").value.trim(),
        phone: document.getElementById("setting-phone").value.trim(),
        email: document.getElementById("setting-email").value.trim(),
        address: document.getElementById("setting-address").value.trim(),
        footerNotice: document.getElementById("setting-footer-notice").value.trim()
      };
      const inactivityTimeoutMinutes = parseInt(document.getElementById("setting-inactivity-mins")?.value) || 30;
      const maxDiscountPercent = parseFloat(document.getElementById("setting-max-discount")?.value) ?? 25;

      try {
        await window.store.updateSettings({
          labProfile: updatedProfile,
          inactivityTimeoutMinutes,
          maxDiscountPercent
        });
        window.app.showToast("✅ تم حفظ إعدادات المختبر وتحديث كافة التقارير والواجهات فورياً", "success");
      } catch (err) {
        window.app.showToast(err.message, "error");
      }
    });

    // تغيير كلمة المرور للمستخدم الحالي
    const pwdForm = document.getElementById("change-own-password-form");
    if (pwdForm) {
      pwdForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const currentPassword = document.getElementById("own-current-pass").value;
        const newPassword = document.getElementById("own-new-pass").value;
        try {
          await window.store.apiFetch('/api/auth/change-password', {
            method: 'POST',
            body: JSON.stringify({ currentPassword, newPassword })
          });
          pwdForm.reset();
          window.app.showToast("تم تغيير كلمة المرور بنجاح", "success");
        } catch (err) {
          window.app.showToast(err.message, "error");
        }
      });
    }

    // تصدير نسخة احتياطية JSON
    document.getElementById("btn-settings-export-json")?.addEventListener("click", () => {
      const token = encodeURIComponent(window.store.state.token || '');
      window.location.href = `/api/backup/export?token=${token}`;
    });

    // نسخة قاعدة بيانات SQLite فورية
    document.getElementById("btn-settings-db-snapshot")?.addEventListener("click", async () => {
      try {
        const res = await window.store.apiFetch('/api/backup/snapshot', { method: 'POST' });
        window.app.showToast(`تم إنشاء نسخة قاعدة البيانات: ${res.backup.fileName}`, "success");
      } catch (err) {
        window.app.showToast(err.message, "error");
      }
    });

    // تصفير بيانات التجربة والبدء من الصفر
    document.getElementById("btn-settings-reset-clinical")?.addEventListener("click", async () => {
      const confirmText = document.getElementById("reset-clinical-confirm-text")?.value || "";
      try {
        const res = await window.store.apiFetch('/api/backup/reset-clinical', {
          method: 'POST',
          body: JSON.stringify({ confirmText })
        });
        await window.store.refreshAll();
        document.getElementById("reset-clinical-confirm-text").value = "";
        window.app.showToast(res.message || "تم تصفير بيانات التجربة بنجاح", "success");
      } catch (err) {
        window.app.showToast(err.message, "error");
      }
    });

    // معاينة وتأكيد الاستيراد
    let pendingImportPayload = null;
    document.getElementById("btn-settings-preview-import")?.addEventListener("click", async () => {
      const fileInput = document.getElementById("settings-import-file");
      const previewBox = document.getElementById("import-preview-box");
      const file = fileInput?.files?.[0];
      if (!file) {
        window.app.showToast("يرجى اختيار ملف JSON أولاً", "error");
        return;
      }
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const res = await window.store.apiFetch('/api/backup/import/preview', {
          method: 'POST',
          body: JSON.stringify(parsed)
        });
        pendingImportPayload = parsed;
        const c = res.counts;
        previewBox.innerHTML = `
          <div style="padding:14px; background:var(--bg-card); border:1.5px solid var(--warning); border-radius:var(--radius-md);">
            <div style="font-weight:800; color:var(--warning); margin-bottom:8px;">⚠️ معاينة البيانات قبل الاستيراد (${res.isLegacyFormat ? 'نسخة النظام القديم' : 'نسخة النظام الجديد'}):</div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(120px, 1fr)); gap:8px; font-size:0.85rem; margin-bottom:12px;">
              <div>المرضى: <strong>${c.patients}</strong></div>
              <div>الطلبات: <strong>${c.orders}</strong></div>
              <div>النتائج: <strong>${c.results}</strong></div>
              <div>التحاليل: <strong>${c.tests}</strong></div>
              <div>الباقات: <strong>${c.packages}</strong></div>
              <div>المستخدمون: <strong>${c.users}</strong></div>
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:10px; align-items:center;">
              <input type="text" id="import-confirm-text" class="form-control" placeholder='اكتب: تأكيد الاستيراد' style="max-width:220px;" />
              <button type="button" id="btn-settings-confirm-import" class="btn btn-danger btn-sm">تنفيذ الاستيراد واستبدال البيانات</button>
            </div>
          </div>
        `;
        document.getElementById("btn-settings-confirm-import")?.addEventListener("click", async () => {
          const confirmText = document.getElementById("import-confirm-text").value;
          try {
            const impRes = await window.store.apiFetch('/api/backup/import/confirm', {
              method: 'POST',
              body: JSON.stringify({ payload: pendingImportPayload, confirmText })
            });
            await window.store.refreshAll();
            window.app.showToast(impRes.message || "تم الاستيراد بنجاح", "success");
            previewBox.innerHTML = '';
          } catch (err) {
            window.app.showToast(err.message, "error");
          }
        });
      } catch (err) {
        previewBox.innerHTML = `<div style="color:var(--danger); font-weight:700; padding:10px; background:var(--danger-light); border-radius:6px;">❌ ${err.message}</div>`;
      }
    });
  }
};
