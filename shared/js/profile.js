(() => {
  const trigger = document.querySelector("[data-profile-trigger]");
  if (!trigger || !window.apiClient) return;
  const profileScriptUrl = document.currentScript?.src
    ? new URL(document.currentScript.src, document.baseURI)
    : new URL("shared/js/profile.js", document.baseURI);
  const appBaseUrl = new URL("../../", profileScriptUrl);

  const copy = {
    en: {
      title: "Profile settings", subtitle: "Update your account details and preferences.",
      photo: "Profile photo", changePhoto: "Choose photo", photoHint: "JPG, PNG, or WebP. Maximum 2 MB.",
      fullName: "Full name", phone: "Phone number", email: "Email address",
      passwordHeading: "Change password", currentPassword: "Current password",
      newPassword: "New password", confirmPassword: "Confirm new password",
      passwordHint: "Leave these fields empty to keep your current password.",
      preferences: "Preferences", language: "Language", appearance: "Appearance",
      english: "English", arabic: "Arabic", dark: "Dark", light: "Light",
      save: "Save changes", close: "Close", loading: "Loading your profile…",
      success: "Your profile was updated successfully.",
      passwordMismatch: "The new password and confirmation do not match.",
      invalidPhoto: "Choose a JPG, PNG, or WebP image smaller than 2 MB.",
      profileError: "Your profile could not be updated. Please try again.",
      passwordError: "Your current password is incorrect.",
      currentPasswordRequired: "Enter your current password to change it.",
    },
    ar: {
      title: "إعدادات الملف الشخصي", subtitle: "حدّث بيانات حسابك وتفضيلاتك.",
      photo: "الصورة الشخصية", changePhoto: "اختر صورة", photoHint: "JPG أو PNG أو WebP، بحد أقصى 2 ميغابايت.",
      fullName: "الاسم الكامل", phone: "رقم الهاتف", email: "البريد الإلكتروني",
      passwordHeading: "تغيير كلمة المرور", currentPassword: "كلمة المرور الحالية",
      newPassword: "كلمة المرور الجديدة", confirmPassword: "تأكيد كلمة المرور الجديدة",
      passwordHint: "اترك الحقول فارغة للإبقاء على كلمة المرور الحالية.",
      preferences: "التفضيلات", language: "اللغة", appearance: "المظهر",
      english: "الإنجليزية", arabic: "العربية", dark: "داكن", light: "فاتح",
      save: "حفظ التغييرات", close: "إغلاق", loading: "جارٍ تحميل الملف الشخصي...",
      success: "تم تحديث الملف الشخصي بنجاح.",
      passwordMismatch: "كلمة المرور الجديدة وتأكيدها غير متطابقين.",
      invalidPhoto: "اختر صورة JPG أو PNG أو WebP أصغر من 2 ميغابايت.",
      profileError: "تعذر تحديث الملف الشخصي. حاول مرة أخرى.",
      passwordError: "كلمة المرور الحالية غير صحيحة.",
      currentPasswordRequired: "أدخل كلمة المرور الحالية لتغييرها.",
    },
  };

  let csrfToken = "";
  let profile = null;
  let previewUrl = "";
  const dialog = document.createElement("dialog");
  dialog.className = "profile-dialog";
  dialog.setAttribute("aria-labelledby", "profile-dialog-title");
  dialog.innerHTML = `
    <form id="profile-form" class="profile-form" novalidate>
      <header class="profile-dialog-header">
        <div><p class="profile-eyebrow" data-profile-text="subtitle"></p><h2 id="profile-dialog-title" data-profile-text="title"></h2></div>
        <button class="profile-close" type="button" data-profile-close data-profile-text="close"></button>
      </header>
      <p class="profile-message" id="profile-message" role="status" aria-live="polite"></p>
      <div class="profile-photo-row">
        <span class="profile-photo-preview" id="profile-photo-preview" aria-hidden="true"></span>
        <div><strong data-profile-text="photo"></strong><label class="profile-file-button"><span data-profile-text="changePhoto"></span><input id="profile-photo-input" name="profile_photo" type="file" accept="image/jpeg,image/png,image/webp"></label><small data-profile-text="photoHint"></small></div>
      </div>
      <label class="profile-field"><span data-profile-text="fullName"></span><input name="full_name" type="text" minlength="2" maxlength="150" autocomplete="name" required></label>
      <label class="profile-field"><span data-profile-text="phone"></span><input name="phone" type="tel" maxlength="32" autocomplete="tel"></label>
      <label class="profile-field"><span data-profile-text="email"></span><input name="email" type="email" readonly disabled></label>
      <section class="profile-password-fields">
        <h3 data-profile-text="passwordHeading"></h3>
        <label class="profile-field"><span data-profile-text="currentPassword"></span><input name="current_password" type="password" maxlength="1024" autocomplete="current-password"></label>
        <label class="profile-field"><span data-profile-text="newPassword"></span><input name="new_password" type="password" minlength="10" maxlength="72" autocomplete="new-password"></label>
        <label class="profile-field"><span data-profile-text="confirmPassword"></span><input name="confirm_password" type="password" minlength="10" maxlength="72" autocomplete="new-password"></label>
        <small data-profile-text="passwordHint"></small>
      </section>
      <section class="profile-preferences">
        <h3 data-profile-text="preferences"></h3>
        <label class="profile-field"><span data-profile-text="language"></span><select id="profile-language"><option value="en"></option><option value="ar"></option></select></label>
        <label class="profile-field"><span data-profile-text="appearance"></span><select id="profile-theme"><option value="dark"></option><option value="light"></option></select></label>
      </section>
      <footer class="profile-dialog-actions"><button class="profile-save" type="submit" data-profile-text="save"></button></footer>
    </form>`;
  document.body.append(dialog);

  const form = dialog.querySelector("#profile-form");
  const message = dialog.querySelector("#profile-message");
  const avatar = dialog.querySelector("#profile-photo-preview");
  const photoInput = dialog.querySelector("#profile-photo-input");
  const editableControls = [...form.querySelectorAll("input:not(:disabled), select, button[type='submit']")];

  function setProfileFieldsEnabled(enabled) {
    editableControls.forEach((control) => {
      control.disabled = !enabled;
    });
  }

  function text(key) {
    return copy[document.documentElement.lang === "ar" ? "ar" : "en"][key];
  }

  function translateDialog() {
    dialog.querySelectorAll("[data-profile-text]").forEach((element) => {
      element.textContent = text(element.dataset.profileText);
    });
    dialog.querySelector('#profile-language option[value="en"]').textContent = text("english");
    dialog.querySelector('#profile-language option[value="ar"]').textContent = text("arabic");
    dialog.querySelector('#profile-theme option[value="dark"]').textContent = text("dark");
    dialog.querySelector('#profile-theme option[value="light"]').textContent = text("light");
    form.lang = document.documentElement.lang;
    form.dir = document.documentElement.dir;
    trigger.setAttribute("aria-label", text("title"));
  }

  function showPhoto(container, source, fallback) {
    container.replaceChildren();
    if (source) {
      const image = document.createElement("img");
      image.src = /^(?:https?:|data:|blob:)/i.test(source)
        ? source
        : new URL(String(source).split("/").filter(Boolean).join("/"), appBaseUrl).href;
      image.alt = "";
      image.onerror = () => {
        container.replaceChildren();
        container.textContent = fallback;
      };
      container.append(image);
    } else {
      container.textContent = fallback;
    }
  }

  function applyProfile(nextProfile) {
    profile = nextProfile;
    const fullName = String(profile.full_name || [profile.first_name, profile.last_name].filter(Boolean).join(" ")).trim();
    const initial = fullName.split(/\s+/).map((part) => part[0] || "").slice(0, 2).join("").toUpperCase() || "PU";
    const triggerAvatar = trigger.querySelector("[data-profile-avatar]");
    const triggerName = trigger.querySelector("[data-profile-name]");
    if (triggerName) triggerName.textContent = fullName;
    if (triggerAvatar) showPhoto(triggerAvatar, profile.photo_url, initial);
    form.elements.full_name.value = fullName;
    form.elements.phone.value = profile.phone || "";
    form.elements.email.value = profile.email || "";
    showPhoto(avatar, profile.photo_url, initial);
    window.dispatchEvent(new CustomEvent("plus-ultra-profile-updated", { detail: { profile } }));
  }

  window.updateProfileTrigger = (user) => {
    if (user && typeof user === "object") applyProfile(user);
  };

  trigger.addEventListener("click", async () => {
    message.textContent = text("loading");
    message.className = "profile-message";
    form.reset();
    setProfileFieldsEnabled(false);
    dialog.showModal();
    try {
      const [sessionResult, profileResult] = await Promise.all([
        window.apiClient("api/auth/session.php"),
        window.apiClient("api/profile.php"),
      ]);
      csrfToken = sessionResult.data?.csrf_token || "";
      applyProfile(profileResult.data?.profile || sessionResult.data?.user || {});
      message.textContent = "";
      dialog.querySelector("#profile-language").value = document.documentElement.lang;
      dialog.querySelector("#profile-theme").value = document.documentElement.dataset.theme;
      setProfileFieldsEnabled(true);
    } catch (error) {
      message.textContent = error.message || text("profileError");
      message.classList.add("is-error");
    }
  });

  dialog.querySelector("[data-profile-close]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => {
    form.reset();
    message.textContent = "";
    message.className = "profile-message";
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = "";
  });

  photoInput.addEventListener("change", () => {
    const file = photoInput.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
      photoInput.value = "";
      message.textContent = text("invalidPhoto");
      message.className = "profile-message is-error";
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(file);
    showPhoto(avatar, previewUrl, "");
  });

  dialog.querySelector("#profile-language").addEventListener("change", (event) => {
    if (document.documentElement.lang !== event.target.value) {
      document.querySelector("[data-language-toggle]")?.click();
    }
    translateDialog();
  });

  dialog.querySelector("#profile-theme").addEventListener("change", (event) => {
    if (document.documentElement.dataset.theme !== event.target.value) {
      document.querySelector("[data-theme-toggle]")?.click();
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const saveButton = form.querySelector(".profile-save");
    const newPassword = form.elements.new_password.value;
    const confirmPassword = form.elements.confirm_password.value;
    if ((newPassword || confirmPassword) && newPassword !== confirmPassword) {
      message.textContent = text("passwordMismatch");
      message.className = "profile-message is-error";
      return;
    }
    if ((newPassword || confirmPassword) && !form.elements.current_password.value) {
      message.textContent = text("currentPasswordRequired");
      message.className = "profile-message is-error";
      return;
    }

    saveButton.disabled = true;
    message.textContent = "";
    try {
      const result = await window.apiClient("api/profile.php", {
        method: "POST",
        headers: { "X-CSRF-Token": csrfToken },
        body: new FormData(form),
      });
      applyProfile(result.data.profile);
      form.elements.current_password.value = "";
      form.elements.new_password.value = "";
      form.elements.confirm_password.value = "";
      photoInput.value = "";
      message.textContent = text("success");
      message.className = "profile-message is-success";
    } catch (error) {
      const messageText = error.status === 422 && /current password/i.test(error.message)
        ? text("passwordError")
        : error.message || text("profileError");
      message.textContent = messageText;
      message.className = "profile-message is-error";
    } finally {
      saveButton.disabled = false;
    }
  });

  window.addEventListener("smart-gym-language-change", translateDialog);
  translateDialog();
})();
