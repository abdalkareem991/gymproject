const state = { csrfToken: "", member: null, searchTimer: null, directoryTimer: null, plans: [], overview: null, paymentMethods: ["CASH", "BANK_TRANSFER"], classRows: [], classTrainers: [] };
const $ = (selector) => document.querySelector(selector);
const t = (key) => window.smartGymTranslations?.[document.documentElement.lang]?.[key]
  || window.smartGymTranslations?.en?.[key]
  || key;
const staffViewNames = new Set(["overview", "gate", "walkin", "requests", "members", "classes"]);
function showStaffView(requestedView, updateHistory = false) {
  const view = staffViewNames.has(requestedView) ? requestedView : "overview";
  document.body.dataset.staffPage = view;
  document.querySelectorAll("[data-staff-view]").forEach((section) => {
    section.hidden = section.dataset.staffView !== view;
  });
  document.querySelectorAll("[data-staff-nav]").forEach((link) => {
    if (link.dataset.staffNav === view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (updateHistory && window.location.hash !== "#" + view) {
    window.history.pushState({ staffView: view }, "", "#" + view);
  }
  window.scrollTo(0, 0);
  if (view === "requests" && state.sessionReady) refreshMembershipRequests();
  if (view === "classes" && state.sessionReady) loadStaffClasses();
}
document.querySelectorAll("[data-staff-nav]").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    showStaffView(link.dataset.staffNav, true);
  });
});
window.addEventListener("popstate", () => showStaffView(window.location.hash.slice(1)));
window.addEventListener("hashchange", () => showStaffView(window.location.hash.slice(1)));
showStaffView(window.location.hash.slice(1));

function announce(message) {
  const target = $("#notice");
  target.textContent = message;
  target.classList.toggle("show", Boolean(message));
}

async function requestJson(url, options = {}) {
  const result = await window.apiClient(url, options);
  return { ...(result.data || {}), message: result.message };
}

const staffWeekOrder = [6, 7, 1, 2, 3, 4, 5];
const staffDayKeys = { 1: "trainerDayMon", 2: "trainerDayTue", 3: "trainerDayWed", 4: "trainerDayThu", 5: "trainerDayFri", 6: "trainerDaySat", 7: "trainerDaySun" };

function staffDate(value) {
  const date = window.parseApiDate?.(value);
  if (!date) return "-";
  return new Intl.DateTimeFormat(document.documentElement.lang === "ar" ? "ar-JO" : "en-GB", { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}

function staffTime(value) {
  const date = window.parseApiDate?.(value);
  return date ? new Intl.DateTimeFormat(document.documentElement.lang === "ar" ? "ar-JO" : "en-GB", { hour: "numeric", minute: "2-digit" }).format(date) : "-";
}

function staffGroupedClasses() {
  const groups = new Map();
  for (const [index, item] of state.classRows.entries()) {
    const key = item.schedule_group_id === null || item.schedule_group_id === undefined
      ? `legacy-${item.id ?? index}`
      : String(item.schedule_group_id);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  const timestamp = (value) => window.parseApiDate?.(value)?.getTime() ?? Number.POSITIVE_INFINITY;
  return [...groups.entries()].map(([id, occurrences]) => ({ id, occurrences: occurrences.sort((a, b) => timestamp(a.starts_at) - timestamp(b.starts_at)) }))
    .sort((a, b) => timestamp(a.occurrences[0]?.starts_at) - timestamp(b.occurrences[0]?.starts_at));
}

function renderStaffClasses() {
  const list = $("#staff-class-list");
  if (!list) return;
  const groups = staffGroupedClasses();
  $("#staff-class-group-count").textContent = String(groups.length);
  list.replaceChildren();
  if (!groups.length) {
    const empty = document.createElement("p");
    empty.className = "muted small";
    empty.textContent = t("staffClassNoSchedules");
    list.append(empty);
    return;
  }
  for (const group of groups) {
    const first = group.occurrences[0];
    const row = document.createElement("article");
    row.className = "staff-class-group";
    const details = document.createElement("div");
    details.className = "staff-class-group-details";
    const title = document.createElement("strong");
    title.textContent = first.title || first.class_type || "-";
    const meta = document.createElement("span");
    meta.textContent = `${first.trainer_first_name || ""} ${first.trainer_last_name || ""}`.trim() || "-";
    const dates = group.occurrences.map((item) => window.parseApiDate?.(item.starts_at)).filter(Boolean);
    const weekdaySet = new Set(dates.map((date) => date.getDay() || 7));
    const days = staffWeekOrder.filter((day) => weekdaySet.has(day)).map((day) => t(staffDayKeys[day])).join(" · ");
    const times = `${staffTime(first.starts_at)} – ${staffTime(first.ends_at)}`;
    const summary = document.createElement("span");
    summary.className = "staff-class-group-summary";
    summary.textContent = `${days || "-"} · ${times} · ${staffDate(dates[0])} – ${staffDate(dates.at(-1))} · ${t("staffClassOccurrencesCount").replace("{count}", String(group.occurrences.length))} · ${first.booked_count || 0}/${first.capacity || 0}`;
    details.append(title, meta, summary);
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "button button-secondary staff-class-toggle";
    toggle.textContent = t("staffShowClassDates");
    const occurrences = document.createElement("div");
    occurrences.className = "staff-class-occurrences";
    occurrences.hidden = true;
    for (const item of group.occurrences) {
      const occurrence = document.createElement("div");
      occurrence.className = "staff-class-occurrence";
      const date = document.createElement("span");
      date.textContent = `${staffDate(item.starts_at)} · ${staffTime(item.starts_at)}–${staffTime(item.ends_at)}`;
      const stateText = document.createElement("span");
      stateText.textContent = `${item.status || "-"} · ${item.booked_count || 0}/${item.capacity || 0}`;
      occurrence.append(date, stateText);
      occurrences.append(occurrence);
    }
    toggle.addEventListener("click", () => {
      occurrences.hidden = !occurrences.hidden;
      toggle.textContent = occurrences.hidden ? t("staffShowClassDates") : t("staffHideClassDates");
    });
    row.append(details, toggle, occurrences);
    list.append(row);
  }
}

function updateStaffClassSummary() {
  const form = $("#staff-class-form");
  if (!form) return;
  const summary = $("#staff-class-summary");
  const button = $("#staff-class-submit");
  const start = $("#staff-repeat-start").value;
  const until = $("#staff-repeat-until").value;
  const weekdays = [...form.querySelectorAll('[name="weekdays"]:checked')];
  const startTime = $("#staff-class-starts").value;
  const endTime = $("#staff-class-ends").value;
  const errorKey = !weekdays.length ? "trainerChooseWeekdays"
    : !start || !until || !startTime || !endTime ? "trainerCompleteSchedule"
      : until < start ? "trainerInvalidRepeatRange"
        : (Date.parse(`${until}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 86400000 > 183 ? "trainerRepeatLimit"
          : endTime <= startTime ? "trainerInvalidClassTimes"
            : (Date.parse(`2000-01-01T${endTime}:00Z`) - Date.parse(`2000-01-01T${startTime}:00Z`)) / 60000 > 240 ? "trainerClassTooLong" : "";
  let count = 0;
  if (!errorKey) {
    const cursor = new Date(`${start}T12:00:00`);
    const last = new Date(`${until}T12:00:00`);
    const selected = new Set(weekdays.map((day) => Number(day.value)));
    while (cursor <= last) {
      if (selected.has(cursor.getDay() || 7)) {
        const startsAt = new Date(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}T${startTime}:00`);
        if (startsAt <= new Date()) { summary.textContent = t("trainerDateInPast"); button.disabled = true; return; }
        count += 1;
      }
      cursor.setDate(cursor.getDate() + 1);
    }
  }
  const error = errorKey || (count ? "" : "trainerNoDatesForPattern");
  summary.textContent = error ? t(error) : t("trainerOccurrenceSummary").replace("{count}", String(count));
  const validTrainer = Boolean($("#staff-class-trainer").value);
  button.disabled = Boolean(error) || !validTrainer;
}

function populateStaffTrainerSelect() {
  const select = $("#staff-class-trainer");
  const selected = select.value;
  select.replaceChildren(new Option(t("trainerChooseCoach"), ""));
  for (const trainer of state.classTrainers) select.add(new Option(trainer.full_name, String(trainer.id)));
  if (state.classTrainers.some((trainer) => String(trainer.id) === selected)) select.value = selected;
  if (!state.classTrainers.length) select.add(new Option(t("trainerNoActiveCoaches"), ""));
  select.disabled = state.classTrainers.length === 0;
  updateStaffClassSummary();
}

async function loadStaffClasses() {
  const list = $("#staff-class-list");
  if (!list) return;
  $("#staff-class-message").textContent = "";
  try {
    const [schedule, coaches] = await Promise.all([requestJson("api/trainer/classes.php"), requestJson("api/trainer/coaches.php")]);
    state.classRows = Array.isArray(schedule.classes) ? schedule.classes : [];
    state.classTrainers = Array.isArray(coaches.trainers) ? coaches.trainers : [];
    populateStaffTrainerSelect();
    renderStaffClasses();
  } catch (error) {
    $("#staff-class-message").textContent = error.message || t("staffClassLoadFailed");
  }
}

function setStaffClassDefaults() {
  const first = new Date();
  first.setDate(first.getDate() + 1);
  const last = new Date(first);
  last.setDate(last.getDate() + 83);
  const asValue = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  $("#staff-repeat-start").value = asValue(first);
  $("#staff-repeat-start").min = asValue(new Date());
  $("#staff-repeat-until").value = asValue(last);
  $("#staff-repeat-until").min = asValue(first);
  $("#staff-repeat-start").max = asValue(new Date(first.getTime() + 182 * 86400000));
  $("#staff-repeat-until").max = asValue(new Date(first.getTime() + 182 * 86400000));
  $("#staff-class-starts").value = "17:00";
  $("#staff-class-ends").value = "18:00";
  updateStaffClassSummary();
}

$("#staff-class-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const button = $("#staff-class-submit");
  const payload = Object.fromEntries(new FormData(form).entries());
  payload.weekdays = [...form.querySelectorAll('[name="weekdays"]:checked')].map((day) => Number(day.value));
  payload.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  button.disabled = true;
  $("#staff-class-message").textContent = "";
  try {
    const result = await requestJson("api/trainer/classes.php", { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken }, body: JSON.stringify(payload) });
    $("#staff-class-message").textContent = t("staffClassCreated").replace("{count}", String(result.occurrence_count || 0));
    form.reset();
    form.querySelector('[name="capacity"]').value = "12";
    form.querySelector('[name="weekdays"][value="1"]').checked = true;
    form.querySelector('[name="weekdays"][value="3"]').checked = true;
    form.querySelector('[name="weekdays"][value="5"]').checked = true;
    setStaffClassDefaults();
    await loadStaffClasses();
  } catch (error) {
    $("#staff-class-message").textContent = error.message;
  } finally {
    updateStaffClassSummary();
  }
});

$("#staff-class-form").addEventListener("input", updateStaffClassSummary);
$("#staff-class-form").addEventListener("change", updateStaffClassSummary);
$("#refresh-staff-classes").addEventListener("click", loadStaffClasses);
window.addEventListener("smart-gym-language-change", () => { populateStaffTrainerSelect(); renderStaffClasses(); updateStaffClassSummary(); });

async function refreshStaffNotifications() {
  try {
    const data = await requestJson("api/staff/notifications.php");
    const count = Number(data.pending_membership_requests) || 0;
    const badge = $("#staff-notification-count");
    const button = $("#staff-notifications");
    badge.textContent = count > 99 ? "99+" : String(count);
    badge.hidden = count === 0;
    button.setAttribute("aria-label", `${t("membershipNotifications")}: ${count}`);
  } catch (error) {
    console.warn("Could not refresh membership notifications.", error);
  }
}

$("#staff-notifications").addEventListener("click", () => showStaffView("requests", true));
window.addEventListener("smart-gym-language-change", refreshStaffNotifications);

function renderPaymentOptions() {
  const labels = {
    CASH: ["staffCash", "Cash"],
    BANK_TRANSFER: ["staffBankTransfer", "Bank transfer"],
  };
  document.querySelectorAll("select[name='method']").forEach((select) => {
    const selected = select.value;
    select.replaceChildren();
    for (const method of state.paymentMethods) {
      const [key, fallback] = labels[method] || [method, method];
      select.add(new Option(t(key), method));
    }
    select.value = state.paymentMethods.includes(selected) ? selected : (state.paymentMethods[0] || "");
    select.disabled = state.paymentMethods.length === 0;
  });
}

async function loadPaymentOptions() {
  const data = await requestJson("api/staff/payment-options.php");
  state.paymentMethods = data.methods || [];
  renderPaymentOptions();
}

function safeText(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text ?? "";
  return element;
}

function personName(member) {
  return member.full_name || `${member.first_name || ""} ${member.last_name || ""}`.trim();
}

function statusLabel(status) {
  return ({
    ACTIVE: t("staffActive"),
    PENDING: t("staffPending"),
    INACTIVE: t("staffInactive"),
    SUSPENDED: t("staffSuspended"),
    DISABLED: t("staffDisabled"),
    NO_MEMBERSHIP: t("staffNoPlan"),
  })[status || "NO_MEMBERSHIP"] || t("staffInactive");
}

function setAccessBanner(member) {
  const banner = $("#access-banner");
  if (!member) {
    banner.className = "access-banner access-idle";
    banner.querySelector("strong").textContent = t("staffAwaitingMember");
    banner.querySelector("small").textContent = t("staffAccessHint");
    return;
  }
  const eligible = member.account_status === "ACTIVE" && member.membership_status === "ACTIVE";
  banner.className = `access-banner ${eligible ? "access-granted" : "access-denied"}`;
  banner.querySelector("strong").textContent = eligible ? t("staffAccessGranted") : t("staffAccessDenied");
  banner.querySelector("small").textContent = eligible
    ? t("staffMembershipValid")
    : (member.membership_status === "PENDING" ? t("staffPaymentRequired") : t("staffMembershipInactive"));
}

function chooseMember(member) {
  state.member = member;
  const fullName = personName(member);
  const memberCode = member.member_code || `#${member.id}`;
  $("#selected-member").replaceChildren(
    safeText("b", "", fullName),
    document.createTextNode(` | ${memberCode} | ${member.email || member.phone || ""} | ${statusLabel(member.membership_status)}`),
  );

  const remaining = member.days_remaining == null ? "-" : `${member.days_remaining} ${t("staffDays")}`;
  const summary = member.membership_id
    ? `${t("staffMember")}: ${fullName} | ${t("staffMemberId")}: ${memberCode} | ${t("staffPlan")}: ${member.plan_name || t("staffNoPlan")} | ${t("staffDuration")}: ${remaining} | ${statusLabel(member.membership_status)}`
    : t("staffNoCurrentPlan");
  $("#checkin-summary").textContent = summary;
  setAccessBanner(member);

  const checkedIn = Boolean(member.is_checked_in);
  $("#checkin-button").disabled = checkedIn || member.account_status !== "ACTIVE" || member.membership_status !== "ACTIVE";
  $("#checkout-button").disabled = !checkedIn;

  const paymentButton = $("#payment-button");
  if (paymentButton) paymentButton.disabled = !(member.membership_id && member.membership_status === "PENDING");
  const paymentSummary = $("#payment-member-summary");
  if (paymentSummary) paymentSummary.textContent = `${fullName} | ${memberCode} | ${member.plan_name || t("staffNoPlan")} | ${statusLabel(member.membership_status)}`;

  const membershipSelect = $("#payment-membership");
  if (membershipSelect) {
    membershipSelect.replaceChildren(new Option(t("staffChoosePendingPlan"), ""));
    if (member.membership_id && member.membership_status === "PENDING") {
      membershipSelect.add(new Option(`${member.plan_name} | ${member.duration_days || "-"} ${t("staffDays")}`, member.membership_id));
      membershipSelect.value = String(member.membership_id);
    }
  }

  const paymentAmount = $("#payment-form [name='amount']");
  if (paymentAmount) paymentAmount.value = Number(member.balance_due) > 0 ? member.balance_due : "";
  renderMembers([member]);
}

function renderMembers(members) {
  const results = $("#search-results");
  results.replaceChildren();
  if (!members.length) {
    results.append(safeText("p", "muted small", t("staffNoSearchResults")));
    return;
  }
  for (const member of members) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "result";
    button.setAttribute("aria-pressed", String(state.member?.id === member.id));
    const details = document.createElement("span");
    const contact = [member.member_code, member.email, member.phone].filter(Boolean).join(" | ");
    details.append(safeText("b", "", personName(member)), safeText("small", "", contact));
    button.append(details, safeText("span", "tag", statusLabel(member.membership_status)));
    button.addEventListener("click", () => chooseMember(member));
    results.append(button);
  }
}

async function searchMembers() {
  const query = $("#member-search").value.trim();
  if (query.length < 2) {
    $("#search-results").replaceChildren(safeText("p", "muted small", t("staffSearchHint")));
    return;
  }
  try {
    const data = await requestJson(`api/staff/members.php?q=${encodeURIComponent(query)}`);
    renderMembers(data.members || []);
  } catch (error) {
    $("#search-results").replaceChildren(safeText("p", "muted small", error.message));
  }
}

function renderDirectory(members) {
  const body = $("#member-directory-body");
  body.replaceChildren();
  if (!members.length) {
    const row = document.createElement("tr");
    const cell = safeText("td", "empty-cell", t("staffNoDirectoryResults"));
    cell.colSpan = 9;
    row.append(cell);
    body.append(row);
    return;
  }
  for (const member of members) {
    const row = document.createElement("tr");
    const id = safeText("td", "", member.member_code || `#${member.id}`);
    const name = safeText("td", "", personName(member));
    const phone = safeText("td", "", member.phone || "-");
    const email = safeText("td", "", member.email || "-");
    const plan = safeText("td", "", member.plan_name || t("staffNoPlan"));
    const durationText = member.days_remaining == null ? "-" : `${member.days_remaining} ${t("staffDays")}`;
    const duration = safeText("td", "", durationText);
    const accountStatus = document.createElement("td");
    accountStatus.append(safeText("span", `status-pill status-${String(member.account_status || "inactive").toLowerCase()}`, statusLabel(member.account_status)));
    const membershipStatus = document.createElement("td");
    membershipStatus.append(safeText("span", `status-pill status-${String(member.membership_status || "inactive").toLowerCase()}`, statusLabel(member.membership_status)));
    const actions = document.createElement("td");
    const actionGroup = document.createElement("div");
    actionGroup.className = "member-row-actions";
    const accountSelect = document.createElement("select");
    accountSelect.className = "row-select";
    accountSelect.setAttribute("aria-label", `${t("staffChangeAccountStatus")} · ${personName(member)}`);
    for (const statusValue of ["ACTIVE", "DISABLED"]) {
      accountSelect.add(new Option(statusLabel(statusValue), statusValue));
    }
    accountSelect.value = member.account_status;
    const saveStatus = safeText("button", "button button-secondary", t("staffApply"));
    saveStatus.type = "button";
    saveStatus.disabled = true;
    accountSelect.addEventListener("change", () => {
      saveStatus.disabled = accountSelect.value === member.account_status;
    });
    saveStatus.addEventListener("click", async () => {
      if (accountSelect.value === member.account_status) return;
      saveStatus.disabled = true;
      try {
        await requestJson("api/staff/members.php", {
          method: "PATCH",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
          body: JSON.stringify({ member_id: member.id, status: accountSelect.value }),
        });
        announce(t("staffMemberStatusUpdated"));
        await Promise.all([loadDirectory(), refreshOverview()]);
        if (state.member?.id === member.id) await refreshSelectedMember();
      } catch (error) {
        announce(error.message);
        saveStatus.disabled = false;
      }
    });
    actionGroup.append(accountSelect, saveStatus);
    if (member.account_status === "ACTIVE" && member.membership_status === "PENDING") {
      const activate = safeText("button", "button button-primary", t("staffReviewActivate"));
      activate.type = "button";
      activate.addEventListener("click", () => {
        chooseMember(member);
        showStaffView("walkin", true);
        window.requestAnimationFrame(() => {
          $("#payment-form [name='amount']").focus();
          $(".pending-payment-card").scrollIntoView({ behavior: "smooth", block: "center" });
        });
      });
      actionGroup.append(activate);
    }
    actions.append(actionGroup);
    row.append(id, name, phone, email, plan, duration, accountStatus, membershipStatus, actions);
    body.append(row);
  }
}

async function loadDirectory() {
  const query = $("#directory-search").value.trim();
  const url = query.length >= 2
    ? `api/staff/members.php?q=${encodeURIComponent(query)}`
    : "api/staff/members.php?directory=1";
  try {
    const data = await requestJson(url);
    renderDirectory(data.members || []);
  } catch (error) {
    const cell = safeText("td", "empty-cell", error.message);
    cell.colSpan = 9;
    const row = document.createElement("tr");
    row.append(cell);
    $("#member-directory-body").replaceChildren(row);
  }
}

async function refreshMembershipRequests() {
  const list = $("#staff-membership-requests");
  if (!list) return;
  try {
    const data = await requestJson("api/staff/membership-requests.php");
    list.replaceChildren();
    if (!data.requests?.length) {
      list.append(safeText("p", "muted", t("staffNoMembershipRequests")));
      return;
    }
    for (const request of data.requests) {
      const card = document.createElement("article");
      card.className = "surface-card staff-request-card";
      const identity = document.createElement("div");
      identity.append(
        safeText("strong", "", personName(request)),
        safeText("small", "muted", `${request.member_code || `#${request.user_id}`} | ${request.email}${request.phone ? ` | ${request.phone}` : ""}`),
      );
      const plan = safeText("span", "tag", request.plan_name);
      const period = safeText("p", "muted small", `${t("staffRequestPeriod")}: ${request.start_date} – ${request.end_date}`);
      const price = safeText("strong", "staff-request-price", `${Number(request.price).toFixed(2)} ${request.currency}`);
      const review = safeText("button", "button button-primary", t("staffReviewActivate"));
      review.type = "button";
      review.addEventListener("click", () => {
        chooseMember({
          id: request.user_id,
          member_code: request.member_code,
          full_name: request.full_name,
          email: request.email,
          phone: request.phone,
          account_status: "ACTIVE",
          membership_id: request.membership_id,
          membership_status: "PENDING",
          plan_name: request.plan_name,
          duration_days: request.duration_days,
          start_date: request.start_date,
          end_date: request.end_date,
          balance_due: request.price,
        });
        showStaffView("walkin", true);
        window.requestAnimationFrame(() => {
          $("#payment-form [name='amount']").focus();
          $(".pending-payment-card").scrollIntoView({ behavior: "smooth", block: "center" });
        });
      });
      const meta = document.createElement("div");
      meta.className = "staff-request-meta";
      meta.append(plan, price);
      const actions = document.createElement("div");
      actions.className = "staff-request-actions";
      actions.append(review);
      card.append(identity, period, meta, actions);
      list.append(card);
    }
  } catch (error) {
    list.replaceChildren(safeText("p", "feedback", error.message));
  }
}

function formatTime(value) {
  if (!value) return "-";
  const date = window.parseApiDate?.(value);
  if (!date) return "-";
  return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })
    .format(date);
}

function renderActivity(data) {
  $("#checkins-today").textContent = data.checkins_today ?? 0;
  $("#members-inside").textContent = data.members_inside ?? 0;
  $("#active-members").textContent = data.active_members ?? 0;
  $("#pending-payments").textContent = data.pending_memberships ?? 0;
  $("#cash-today").textContent = data.cash_today?.length
    ? data.cash_today.map((item) => `${item.total} ${item.currency}`).join(" | ")
    : "0.00 JOD";

  const attendance = $("#attendance-list");
  attendance.replaceChildren();
  if (!data.attendance?.length) {
    const row = document.createElement("tr");
    const cell = safeText("td", "empty-cell", t("staffNoVisits"));
    cell.colSpan = 4;
    row.append(cell);
    attendance.append(row);
  }
  for (const item of data.attendance || []) {
    const row = document.createElement("tr");
    row.append(
      safeText("td", "", `${item.first_name} ${item.last_name}`),
      safeText("td", "", formatTime(item.check_in_at)),
      safeText("td", "", item.check_out_at ? formatTime(item.check_out_at) : "-"),
    );
    const status = document.createElement("td");
    status.append(safeText("span", `status-pill ${item.check_out_at ? "" : "status-active"}`, item.check_out_at ? t("staffCheckedOut") : t("staffOnSite")));
    row.append(status);
    attendance.append(row);
  }

  const payments = $("#payments-list");
  payments.replaceChildren();
  if (!data.payments?.length) payments.append(safeText("p", "muted small", t("staffNoPayments")));
  for (const item of data.payments || []) {
    const line = document.createElement("div");
    line.className = "payment-row";
    const info = document.createElement("span");
    const methodLabel = item.method === "CASH" ? t("staffCash")
      : item.method === "CARD" ? t("staffCard")
        : item.method === "BANK_TRANSFER" ? t("staffBankTransfer") : item.method;
    info.append(safeText("strong", "", `${item.first_name} ${item.last_name}`), safeText("small", "", `${formatTime(item.paid_at)} | ${methodLabel}`));
    line.append(info, safeText("span", "payment-amount", `${item.amount} ${item.currency}`));
    payments.append(line);
  }
}

async function refreshOverview() {
  try {
    state.overview = await requestJson("api/staff/overview.php");
    renderActivity(state.overview);
  } catch (error) {
    announce(error.message);
  }
}

async function refreshSelectedMember() {
  if (!state.member) return;
  const data = await requestJson(`api/staff/members.php?q=${encodeURIComponent(state.member.id)}`);
  const fresh = data.members?.find((member) => Number(member.id) === Number(state.member.id));
  if (fresh) chooseMember(fresh);
}

async function recordVisit(action) {
  if (!state.member) return;
  const button = action === "checkin" ? $("#checkin-button") : $("#checkout-button");
  button.disabled = true;
  $("#checkin-message").textContent = "";
  try {
    const result = await requestJson(`api/staff/${action}.php`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
      body: JSON.stringify({ user_id: state.member.id, notes: $("#checkin-notes").value }),
    });
    $("#checkin-message").textContent = result.message;
    $("#checkin-notes").value = "";
    await Promise.all([refreshOverview(), refreshSelectedMember()]);
  } catch (error) {
    $("#checkin-message").textContent = error.message;
    chooseMember(state.member);
  }
}

async function loadPlans() {
  const data = await requestJson("api/staff/members.php?plans=1");
  state.plans = data.plans || [];
  const select = $("#walkin-plan");
  for (const plan of state.plans) {
    select.add(new Option(`${plan.title} | ${plan.duration_days} ${t("staffDays")} | ${plan.price} ${plan.currency}`, plan.id));
  }
}

$("#member-search").addEventListener("input", () => {
  clearTimeout(state.searchTimer);
  state.searchTimer = setTimeout(searchMembers, 220);
});
$("#directory-search").addEventListener("input", () => {
  clearTimeout(state.directoryTimer);
  state.directoryTimer = setTimeout(loadDirectory, 250);
});
$("#walkin-plan").addEventListener("change", (event) => {
  const plan = state.plans.find((item) => String(item.id) === event.target.value);
  if (plan) $("#walkin-form [name='amount']").value = plan.price;
});
$("#checkin-button").addEventListener("click", () => recordVisit("checkin"));
$("#checkout-button").addEventListener("click", () => recordVisit("checkout"));

$("#walkin-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const button = $("#walkin-button");
  button.disabled = true;
  $("#walkin-message").textContent = "";
  const formData = Object.fromEntries(new FormData(form).entries());
  try {
    const registration = await requestJson("api/staff/members.php", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
      body: JSON.stringify({
        full_name: formData.full_name,
        email: formData.email,
        phone: formData.phone,
        password: formData.password,
        plan_id: formData.plan_id,
      }),
    });
    try {
      const payment = await requestJson("api/staff/payment.php", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
        body: JSON.stringify({
          user_id: registration.user_id,
          membership_id: registration.membership_id,
          amount: formData.amount,
          method: formData.method,
          notes: "Walk-in registration",
        }),
      });
      $("#walkin-message").textContent = `${payment.message} ${payment.amount} ${payment.currency}`;
      form.reset();
      await Promise.all([refreshOverview(), loadDirectory()]);
      const lookup = await requestJson(`api/staff/members.php?q=${encodeURIComponent(registration.user_id)}`);
      if (lookup.members?.[0]) chooseMember(lookup.members[0]);
    } catch (error) {
      $("#walkin-message").textContent = `${t("staffRegisteredPaymentPending")} ${error.message}`;
      await Promise.all([refreshOverview(), loadDirectory()]);
    }
  } catch (error) {
    $("#walkin-message").textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

$("#payment-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.member || state.member.membership_status !== "PENDING") return;
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const button = $("#payment-button");
  button.disabled = true;
  $("#payment-message").textContent = "";
  const formData = Object.fromEntries(new FormData(form).entries());
  try {
    const payment = await requestJson("api/staff/payment.php", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": state.csrfToken },
      body: JSON.stringify({
        user_id: state.member.id,
        membership_id: formData.membership_id,
        amount: formData.amount,
        method: formData.method,
        notes: "Reception membership activation",
      }),
    });
    $("#payment-message").textContent = `${payment.message} ${payment.amount} ${payment.currency}`;
    await Promise.all([refreshOverview(), loadDirectory(), refreshSelectedMember()]);
    await Promise.all([refreshMembershipRequests(), refreshStaffNotifications()]);
  } catch (error) {
    $("#payment-message").textContent = error.message;
    button.disabled = false;
  }
});

$("#refresh").addEventListener("click", () => Promise.all([refreshOverview(), loadDirectory(), refreshStaffNotifications()]));
$("#refresh-staff-requests").addEventListener("click", () => refreshMembershipRequests());
$("#logout").addEventListener("click", async () => {
  try {
    await requestJson("api/auth/logout.php", { method: "POST", headers: { "X-CSRF-Token": state.csrfToken } });
    window.navigateWithLoader("login.html");
  } catch (error) {
    announce(error.message);
  }
});

(async function init() {
  const skeleton = $("[data-skeleton-screen]");
  try {
    const session = await requestJson("api/auth/session.php");
    state.csrfToken = session.csrf_token;
    if (!session.user) {
      window.navigateWithLoader("login.html");
      return;
    }
    if (!["STAFF", "ADMIN"].includes(session.user.role)) {
      window.navigateWithLoader("member.html");
      return;
    }
    const name = `${session.user.first_name} ${session.user.last_name}`.trim();
    $("#staff-name").textContent = name;
    $("#staff-pill-name").textContent = name;
    $(".staff-avatar").textContent = name.charAt(0).toUpperCase() || "S";
    window.updateProfileTrigger?.(session.user);
    state.sessionReady = true;
    setStaffClassDefaults();
    await Promise.all([refreshOverview(), loadPlans(), loadDirectory(), loadPaymentOptions(), refreshMembershipRequests(), refreshStaffNotifications(), loadStaffClasses()]);
    window.setInterval(() => {
      refreshStaffNotifications();
      if (document.body.dataset.staffPage === "requests") refreshMembershipRequests();
    }, 30_000);
  } catch (error) {
    announce(error.message);
  } finally {
    if (skeleton) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      skeleton.classList.add("is-hidden");
      skeleton.setAttribute("aria-hidden", "true");
    }
  }
})();

window.addEventListener("smart-gym-language-change", () => {
  renderPaymentOptions();
  if (state.member) chooseMember(state.member);
  else setAccessBanner(null);
  if (state.overview) renderActivity(state.overview);
  renderStaffClasses();
  populateStaffTrainerSelect();
  if ($("#member-search").value.trim().length >= 2) searchMembers();
  loadDirectory();
});
