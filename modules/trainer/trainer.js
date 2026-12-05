const api = {
  csrfToken: "",
  user: null,
  trainers: [],
  classes: [],
};

const $ = (selector) => document.querySelector(selector);
let selectedClassId = null;
let rosterData = null;
let pendingCancelId = null;
let activeClassFilter = "UPCOMING";
const expandedGroupIds = new Set();
let classReminderScheduler = null;

function t(key, fallback = key) {
  const language = document.documentElement.lang === "ar" ? "ar" : "en";
  return window.smartGymTranslations?.[language]?.[key] || fallback;
}

async function request(url, options = {}) {
  const result = await window.apiClient(url, options);
  return { ...(result.data || {}), message: result.message };
}

function announce(message) {
  const notice = $("#notice");
  notice.textContent = message || "";
  notice.classList.toggle("show", Boolean(message));
}

function formatDateTime(value) {
  const date = window.parseApiDate?.(value);
  if (!date) return "-";
  return new Intl.DateTimeFormat(document.documentElement.lang === "ar" ? "ar-JO" : "en-GB", {
    weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit",
  }).format(date);
}

function formatDate(value) {
  const date = window.parseApiDate?.(value);
  if (!date) return "-";
  return new Intl.DateTimeFormat(document.documentElement.lang === "ar" ? "ar-JO" : "en-GB", {
    day: "2-digit", month: "2-digit", year: "numeric",
  }).format(date);
}

function classStatus(item) {
  if (item.status !== "SCHEDULED") return item.status;
  const now = Date.now();
  const starts = window.parseApiDate?.(item.starts_at)?.getTime() ?? Number.POSITIVE_INFINITY;
  const ends = window.parseApiDate?.(item.ends_at)?.getTime() ?? Number.NEGATIVE_INFINITY;
  return starts <= now && ends > now ? "IN_PROGRESS" : item.status;
}

function classMatchesFilter(item, filter, now = new Date()) {
  const startsAt = window.parseApiDate?.(item.starts_at);
  if (!startsAt) return false;
  const status = classStatus(item);
  if (filter === "CANCELLED") return item.status === "CANCELLED";
  if (filter === "TODAY") {
    return startsAt.getFullYear() === now.getFullYear()
      && startsAt.getMonth() === now.getMonth()
      && startsAt.getDate() === now.getDate()
      && item.status !== "CANCELLED";
  }
  if (filter === "PAST") return item.status !== "CANCELLED" && status !== "IN_PROGRESS" && startsAt < now;
  if (filter === "UPCOMING") return status === "IN_PROGRESS" || (status === "SCHEDULED" && startsAt >= now);
  return true;
}

function statusLabel(status) {
  const keys = { SCHEDULED: "trainerStatusScheduled", CANCELLED: "trainerStatusCancelled", COMPLETED: "trainerStatusCompleted", IN_PROGRESS: "trainerStatusInProgress" };
  const fallbacks = { SCHEDULED: "Scheduled", CANCELLED: "Cancelled", COMPLETED: "Completed", IN_PROGRESS: "In progress" };
  return t(keys[status], fallbacks[status] || status);
}

function renderMetrics() {
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endOfDay = startOfDay + 86400000;
  const today = api.classes.filter((item) => {
    const starts = window.parseApiDate?.(item.starts_at)?.getTime() ?? Number.NaN;
    return starts >= startOfDay && starts < endOfDay && item.status !== "CANCELLED";
  });
  const scheduled = api.classes.filter((item) => ["SCHEDULED", "IN_PROGRESS"].includes(classStatus(item)));
  const booked = scheduled.reduce((sum, item) => sum + Number(item.booked_count || 0), 0);
  const seats = scheduled.reduce((sum, item) => sum + Number(item.capacity || 0), 0);
  $("#kpi-classes-today").textContent = String(today.length);
  $("#kpi-booked-athletes").textContent = String(booked);
  $("#kpi-occupancy").textContent = `${seats ? Math.round((booked / seats) * 100) : 0}%`;
  $("#kpi-completed").textContent = String(api.classes.filter((item) => item.status === "COMPLETED").length);
}

function classOccurrenceRow(item) {
  const row = document.createElement("article");
  row.className = "trainer-occurrence-row";
  const time = document.createElement("strong");
  time.className = "occurrence-date";
  time.textContent = `${formatDateTime(item.starts_at)} – ${formatDateTime(item.ends_at)}`;
  const status = document.createElement("span");
  const currentStatus = classStatus(item);
  status.className = `class-status ${currentStatus.toLowerCase().replace("_", "-")}`;
  status.textContent = statusLabel(currentStatus);
  const info = document.createElement("p");
  info.className = "class-info";
  info.textContent = `${item.booked_count} ${t("trainerBooked", "booked")} / ${item.capacity}`;
  const progress = document.createElement("div");
  progress.className = "seat-progress";
  progress.setAttribute("role", "progressbar");
  progress.setAttribute("aria-valuemin", "0");
  progress.setAttribute("aria-valuemax", String(item.capacity));
  progress.setAttribute("aria-valuenow", String(item.booked_count));
  const fill = document.createElement("span");
  fill.style.width = `${Math.min(100, item.capacity ? (item.booked_count / item.capacity) * 100 : 0)}%`;
  progress.append(fill);
  const actions = document.createElement("div");
  actions.className = "class-actions";
  const rosterButton = document.createElement("button");
  rosterButton.type = "button";
  rosterButton.className = "secondary-button";
  rosterButton.textContent = t("trainerViewRoster", "View roster");
  rosterButton.addEventListener("click", () => loadRoster(item));
  actions.append(rosterButton);
  const startsAt = window.parseApiDate?.(item.starts_at);
  if (item.status === "SCHEDULED" && startsAt && startsAt > new Date()) {
    const cancelButton = document.createElement("button");
    cancelButton.type = "button";
    cancelButton.className = "text-button";
    cancelButton.textContent = t("trainerCancelClass", "Cancel class");
    cancelButton.addEventListener("click", () => openCancelDialog(item.id));
    actions.append(cancelButton);
  }
  row.append(time, status, info, progress, actions);
  return row;
}

function groupClassOccurrences(classes) {
  const groups = new Map();
  for (const item of classes) {
    const key = String(item.schedule_group_id || `legacy-${item.id}`);
    if (!groups.has(key)) {
      groups.set(key, {
        id: key,
        title: item.title,
        classType: item.class_type,
        trainerName: `${item.trainer_first_name || ""} ${item.trainer_last_name || ""}`.trim(),
        capacity: Number(item.capacity || 0),
        occurrences: [],
      });
    }
    groups.get(key).occurrences.push(item);
  }
  return [...groups.values()].map((group) => {
    group.occurrences.sort((a, b) => (window.parseApiDate?.(a.starts_at)?.getTime() ?? 0) - (window.parseApiDate?.(b.starts_at)?.getTime() ?? 0));
    return group;
  });
}

function scheduleDays(group) {
  const days = new Set(group.occurrences.map((item) => window.parseApiDate?.(item.starts_at)?.getDay()).filter(Number.isInteger));
  const orderedDays = [[6, "trainerDaySat"], [0, "trainerDaySun"], [1, "trainerDayMon"], [2, "trainerDayTue"], [3, "trainerDayWed"], [4, "trainerDayThu"], [5, "trainerDayFri"]];
  return orderedDays.filter(([day]) => days.has(day)).map(([, key]) => t(key, key)).join(" · ");
}

function scheduleGroupCard(group, visibleOccurrences) {
  const card = document.createElement("article");
  card.className = "trainer-series-row";
  const summary = document.createElement("div");
  summary.className = "trainer-series-summary";
  const titleBlock = document.createElement("div");
  titleBlock.className = "trainer-series-title";
  const title = document.createElement("h3");
  title.textContent = group.title;
  const type = document.createElement("span");
  type.className = "class-type";
  type.textContent = group.classType || t("classesGroupClass", "Group class");
  titleBlock.append(title, type);

  const first = group.occurrences[0];
  const last = group.occurrences[group.occurrences.length - 1];
  const schedule = document.createElement("p");
  schedule.className = "class-info";
  const firstStart = window.parseApiDate?.(first?.starts_at);
  const firstEnd = window.parseApiDate?.(first?.ends_at);
  const timeLocale = document.documentElement.lang === "ar" ? "ar-JO" : "en-GB";
  const timeRange = firstStart && firstEnd
    ? `${new Intl.DateTimeFormat(timeLocale, { hour: "numeric", minute: "2-digit" }).format(firstStart)} – ${new Intl.DateTimeFormat(timeLocale, { hour: "numeric", minute: "2-digit" }).format(firstEnd)}`
    : "";
  const bookedCount = group.occurrences.reduce((total, item) => total + Number(item.booked_count || 0), 0);
  const details = [scheduleDays(group), timeRange, first && last ? `${formatDate(first.starts_at)} – ${formatDate(last.starts_at)}` : "", `${t("trainerCapacity", "Capacity")}: ${group.capacity}`, `${bookedCount} ${t("trainerBooked", "booked")}`];
  if (api.user.role === "ADMIN" && group.trainerName) details.unshift(`${t("trainerCoach", "Trainer")}: ${group.trainerName}`);
  schedule.textContent = details.filter(Boolean).join(" · ");

  const actions = document.createElement("div");
  actions.className = "trainer-series-actions";
  const count = document.createElement("span");
  count.className = "count-badge";
  count.textContent = `${visibleOccurrences.length} ${t("trainerOccurrenceCount", "dates")}`;
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "secondary-button";
  const occurrenceList = document.createElement("div");
  occurrenceList.className = "trainer-occurrence-list";
  occurrenceList.hidden = !expandedGroupIds.has(group.id);
  const updateToggle = () => {
    const expanded = !occurrenceList.hidden;
    toggle.textContent = expanded ? t("trainerHideOccurrences", "Hide dates") : t("trainerShowOccurrences", "View dates");
    toggle.setAttribute("aria-expanded", String(expanded));
  };
  toggle.addEventListener("click", () => {
    occurrenceList.hidden = !occurrenceList.hidden;
    if (occurrenceList.hidden) expandedGroupIds.delete(group.id);
    else expandedGroupIds.add(group.id);
    updateToggle();
  });
  for (const item of visibleOccurrences) occurrenceList.append(classOccurrenceRow(item));
  updateToggle();
  actions.append(count, toggle);
  summary.append(titleBlock, schedule, actions);
  card.append(summary, occurrenceList);
  return card;
}

function renderClasses() {
  const list = $("#class-list");
  const matchingGroups = groupClassOccurrences(api.classes).map((group) => ({
    group,
    visible: group.occurrences.filter((item) => classMatchesFilter(item, activeClassFilter)),
  })).filter((entry) => entry.visible.length);
  matchingGroups.sort((left, right) => {
    const leftTime = window.parseApiDate?.(left.visible[0].starts_at)?.getTime() ?? 0;
    const rightTime = window.parseApiDate?.(right.visible[0].starts_at)?.getTime() ?? 0;
    return ["PAST", "CANCELLED", "ALL"].includes(activeClassFilter) ? rightTime - leftTime : leftTime - rightTime;
  });
  $("#class-count").textContent = String(matchingGroups.length);
  list.replaceChildren();
  if (!matchingGroups.length) {
    const empty = document.createElement("div");
    empty.className = "trainer-empty-state";
    const message = document.createElement("p");
    message.textContent = api.classes.length
      ? t("trainerNoFilteredClasses", "There are no classes in this view.")
      : t("trainerNoClasses", "No sessions are scheduled yet.");
    empty.append(message);
    if (!api.classes.length) {
      const createButton = document.createElement("button");
      createButton.type = "button";
      createButton.className = "secondary-button";
      createButton.textContent = t("trainerCreateFirstClass", "Create the first weekly class");
      createButton.addEventListener("click", () => $("#new-session").scrollIntoView({ behavior: "smooth", block: "start" }));
      empty.append(createButton);
    }
    list.append(empty);
  } else {
    for (const { group, visible } of matchingGroups) list.append(scheduleGroupCard(group, visible));
  }
  renderMetrics();
}

function renderTrainerOptions() {
  const field = $("#trainer-select-field");
  const select = $("#trainer-select");
  const identityField = $("#trainer-identity-field");
  if (api.user.role === "TRAINER") {
    field.hidden = true;
    identityField.hidden = false;
    $("#trainer-identity").value = api.user.full_name || `${api.user.first_name} ${api.user.last_name}`.trim();
    select.required = false;
    $("#create-button").disabled = false;
    return;
  }
  identityField.hidden = true;
  field.hidden = false;
  select.required = true;
  select.replaceChildren(new Option(t("trainerChooseCoach", "Choose a trainer"), ""));
  const seenTrainerIds = new Set();
  for (const trainer of api.trainers) {
    const trainerId = String(trainer.id ?? "").trim();
    const trainerName = [trainer.first_name, trainer.last_name].filter(Boolean).join(" ").trim()
      || String(trainer.full_name || trainer.name || "").trim();
    if (!trainerId || !trainerName || seenTrainerIds.has(trainerId)) continue;
    seenTrainerIds.add(trainerId);
    select.add(new Option(trainerName, trainerId));
  }
  const status = $("#trainer-select-status");
  if (!seenTrainerIds.size) {
    select.add(new Option(t("trainerNoActiveCoaches", "No active trainers are available."), ""));
    status.textContent = t("trainerNoActiveCoaches", "No active trainers are available.");
    $("#create-button").disabled = true;
  } else {
    status.textContent = "";
    $("#create-button").disabled = false;
  }
}

async function loadTrainerOptions() {
  if (api.user.role !== "ADMIN") {
    renderTrainerOptions();
    updateRecurrenceSummary();
    return;
  }

  try {
    const data = await request("api/trainer/coaches.php");
    api.trainers = Array.isArray(data.trainers) ? data.trainers : [];
    renderTrainerOptions();
  } catch (error) {
    api.trainers = [];
    const select = $("#trainer-select");
    select.replaceChildren(new Option(t("trainerLoadCoachesFailed", "Could not load trainers. Use Refresh schedule to try again."), ""));
    $("#trainer-select-status").textContent = t("trainerLoadCoachesFailed", "Could not load trainers. Use Refresh schedule to try again.");
    $("#create-button").disabled = true;
    console.error("Could not load active trainer names.", error);
  }
  updateRecurrenceSummary();
}

async function loadSchedule() {
  const trainerRequest = loadTrainerOptions();
  try {
    const data = await request("api/trainer/classes.php");
    api.classes = data.classes || [];
    classReminderScheduler?.update(api.classes);
    renderClasses();
  } finally {
    await trainerRequest;
  }
}

function renderRoster(data) {
  rosterData = data;
  $("#roster-table-wrap").hidden = false;
  const classInfo = data.class;
  $("#roster-title").textContent = classInfo.title;
  $("#roster-count").textContent = `${data.roster.length} / ${classInfo.capacity}`;
  const classStart = window.parseApiDate?.(classInfo.starts_at);
  const started = classStart !== null && classStart <= new Date();
  const hint = classInfo.status === "CANCELLED"
    ? t("trainerClassCancelledHint", "This class was cancelled.")
    : started ? t("trainerAttendanceHint", "Mark each booked member as attended or absent.") : t("trainerAttendanceLaterHint", "Attendance controls will be available when the class starts.");
  $("#roster-hint").textContent = hint;
  const counts = data.roster.reduce((result, booking) => {
    if (booking.booking_status === "ATTENDED") result.present += 1;
    else if (booking.booking_status === "NO_SHOW") result.absent += 1;
    else if (booking.booking_status === "BOOKED") result.pending += 1;
    return result;
  }, { present: 0, absent: 0, pending: 0 });
  $("#attendance-present").textContent = String(counts.present);
  $("#attendance-absent").textContent = String(counts.absent);
  $("#attendance-pending").textContent = String(counts.pending);
  $("#attendance-summary").hidden = false;

  const list = $("#roster-list");
  list.replaceChildren();
  if (!data.roster.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 6;
    cell.className = "muted";
    cell.textContent = t("trainerNoMembers", "No members have booked this class.");
    row.append(cell);
    list.append(row);
    return;
  }
  for (const booking of data.roster) {
    const row = document.createElement("tr");
    const memberId = document.createElement("td");
    memberId.textContent = booking.member_code || String(booking.user_id);
    const name = document.createElement("td");
    name.textContent = `${booking.first_name} ${booking.last_name}`.trim();
    const phone = document.createElement("td");
    phone.textContent = booking.phone || "—";
    const subscriptionCell = document.createElement("td");
    const subscription = document.createElement("span");
    subscription.className = `booking-status ${booking.subscription_status.toLowerCase()}`;
    subscription.textContent = booking.subscription_status === "ACTIVE" ? t("trainerSubscriptionActive", "Active") : t("trainerSubscriptionInactive", "Inactive");
    subscriptionCell.append(subscription);
    const attendanceCell = document.createElement("td");
    const attendance = document.createElement("span");
    attendance.className = `booking-status ${booking.booking_status.toLowerCase()}`;
    const attendanceKeys = { BOOKED: ["trainerStatusPending", "Pending"], ATTENDED: ["trainerStatusPresent", "Present"], NO_SHOW: ["trainerStatusAbsent", "Absent"] };
    const attendanceText = attendanceKeys[booking.booking_status] || ["trainerStatusCancelled", "Cancelled"];
    attendance.textContent = t(attendanceText[0], attendanceText[1]);
    attendanceCell.append(attendance);
    const actionsCell = document.createElement("td");
    const controls = document.createElement("div");
    controls.className = "attendance-controls";
    if (booking.booking_status === "BOOKED" && started && classInfo.status !== "CANCELLED") {
      for (const [statusValue, labelKey, fallback] of [["ATTENDED", "trainerMarkPresent", "Present"], ["NO_SHOW", "trainerMarkAbsent", "Absent"]]) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "mini-button";
        button.textContent = t(labelKey, fallback);
        button.addEventListener("click", () => markAttendance(booking.booking_id, statusValue, button));
        controls.append(button);
      }
    } else {
      controls.textContent = "—";
    }
    actionsCell.append(controls);
    row.append(memberId, name, phone, subscriptionCell, attendanceCell, actionsCell);
    list.append(row);
  }
}

async function loadRoster(item) {
  selectedClassId = item.id;
  $("#roster-title").textContent = item.title;
  $("#roster-hint").textContent = t("trainerLoadingRoster", "Loading roster…");
  $("#attendance-summary").hidden = true;
  $("#roster-table-wrap").hidden = false;
  $("#roster-list").replaceChildren();
  const loadingRow = document.createElement("tr");
  const loadingCell = document.createElement("td");
  loadingCell.colSpan = 6;
  loadingCell.className = "roster-empty-cell";
  loadingCell.textContent = t("trainerLoadingRoster", "Loading roster…");
  loadingRow.append(loadingCell);
  $("#roster-list").append(loadingRow);
  try {
    renderRoster(await request(`api/trainer/roster.php?class_id=${encodeURIComponent(item.id)}`));
    $("#roster").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    $("#roster-hint").textContent = error.message;
  }
}

function openCancelDialog(classId) {
  pendingCancelId = classId;
  const dialog = $("#cancel-dialog");
  if (typeof dialog.showModal === "function") dialog.showModal();
  else if (window.confirm(t("trainerCancelCopy", "Members will see that this class is cancelled."))) confirmCancel();
}

async function confirmCancel() {
  if (!pendingCancelId) return;
  const classId = pendingCancelId;
  const button = $("#cancel-dialog-confirm");
  button.disabled = true;
  try {
    const result = await request("api/trainer/cancel-class.php", {
      method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": api.csrfToken },
      body: JSON.stringify({ class_id: classId }),
    });
    $("#cancel-dialog").close();
    pendingCancelId = null;
    announce(result.message);
    await loadSchedule();
    const selected = api.classes.find((item) => item.id === selectedClassId);
    if (selected) await loadRoster(selected);
  } catch (error) {
    announce(error.message);
  } finally {
    button.disabled = false;
  }
}

async function markAttendance(bookingId, status, button) {
  button.disabled = true;
  try {
    const result = await request("api/trainer/attendance.php", {
      method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": api.csrfToken },
      body: JSON.stringify({ booking_id: bookingId, status }),
    });
    announce(result.message);
    await loadSchedule();
    const selected = api.classes.find((item) => item.id === selectedClassId);
    if (selected) await loadRoster(selected);
  } catch (error) {
    announce(error.message);
    button.disabled = false;
  }
}

function rerenderForLanguage() {
  renderClasses();
  if (rosterData) renderRoster(rosterData);
  updateRecurrenceSummary();
}

function dateInputValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function setScheduleDefaults() {
  const firstDate = new Date();
  firstDate.setDate(firstDate.getDate() + 1);
  const repeatUntil = new Date(firstDate);
  repeatUntil.setDate(repeatUntil.getDate() + 83);
  const maximumDate = new Date(firstDate);
  maximumDate.setDate(maximumDate.getDate() + 182);
  $("#repeat-start-date").value = dateInputValue(firstDate);
  $("#repeat-start-date").min = dateInputValue(new Date());
  $("#repeat-until").value = dateInputValue(repeatUntil);
  $("#repeat-until").min = dateInputValue(firstDate);
  $("#repeat-until").max = dateInputValue(maximumDate);
  $("#starts-at").value = "17:00";
  $("#ends-at").value = "18:00";
  updateRecurrenceSummary();
}

function buildWeeklyOccurrences() {
  const selectedDays = [...document.querySelectorAll('input[name="weekdays"]:checked')].map((input) => Number(input.value));
  if (!selectedDays.length) return { occurrences: [], error: t("trainerChooseWeekdays", "Select at least one weekday.") };

  const [startYear, startMonth, startDay] = $("#repeat-start-date").value.split("-").map(Number);
  const [untilYear, untilMonth, untilDay] = $("#repeat-until").value.split("-").map(Number);
  const [startHour, startMinute] = $("#starts-at").value.split(":").map(Number);
  const [endHour, endMinute] = $("#ends-at").value.split(":").map(Number);
  if (![startYear, startMonth, startDay, untilYear, untilMonth, untilDay, startHour, startMinute, endHour, endMinute].every(Number.isFinite)) {
    return { occurrences: [], error: t("trainerCompleteSchedule", "Choose the repeat dates and class times.") };
  }

  const cursor = new Date(startYear, startMonth - 1, startDay, 12);
  const lastDay = new Date(untilYear, untilMonth - 1, untilDay, 12);
  if (lastDay < cursor) return { occurrences: [], error: t("trainerInvalidRepeatRange", "The repeat-until date must be on or after the first date.") };
  const rangeDays = Math.floor((Date.UTC(untilYear, untilMonth - 1, untilDay) - Date.UTC(startYear, startMonth - 1, startDay)) / 86400000);
  if (rangeDays > 183) return { occurrences: [], error: t("trainerRepeatLimit", "Weekly schedules can be planned up to six months ahead.") };

  const occurrences = [];
  while (cursor <= lastDay) {
    const weekday = cursor.getDay() || 7;
    if (selectedDays.includes(weekday)) {
      const startsAt = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate(), startHour, startMinute);
      const endsAt = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate(), endHour, endMinute);
      if (endsAt <= startsAt) return { occurrences: [], error: t("trainerInvalidClassTimes", "The end time must be after the start time on the same day.") };
      if (startsAt <= new Date()) return { occurrences: [], error: t("trainerDateInPast", "The next selected class time must be in the future.") };
      if ((endsAt - startsAt) / 60000 > 240) return { occurrences: [], error: t("trainerClassTooLong", "A class cannot be longer than four hours.") };
      occurrences.push({ starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString() });
      if (occurrences.length > 200) return { occurrences: [], error: t("trainerTooManyOccurrences", "This weekly schedule creates too many class dates.") };
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  if (!occurrences.length) return { occurrences, error: t("trainerNoDatesForPattern", "The selected weekdays do not occur in this date range.") };
  return { occurrences, error: "" };
}

function updateRecurrenceSummary() {
  const firstDateValue = $("#repeat-start-date").value;
  if (firstDateValue) {
    const [year, month, day] = firstDateValue.split("-").map(Number);
    const firstDate = new Date(year, month - 1, day, 12);
    const maximumDate = new Date(firstDate);
    maximumDate.setDate(maximumDate.getDate() + 182);
    $("#repeat-until").min = firstDateValue;
    $("#repeat-until").max = dateInputValue(maximumDate);
    if ($("#repeat-until").value && $("#repeat-until").value < firstDateValue) {
      $("#repeat-until").value = firstDateValue;
    }
  }
  const result = buildWeeklyOccurrences();
  const summary = $("#recurrence-summary");
  summary.textContent = result.error || t("trainerOccurrenceSummary", "This weekly pattern creates {count} class dates.").replace("{count}", String(result.occurrences.length));
  const adminNeedsTrainer = api.user?.role === "ADMIN" && !api.trainers.length;
  $("#create-button").disabled = Boolean(result.error) || adminNeedsTrainer;
}

$("#class-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const schedule = buildWeeklyOccurrences();
  if (!form.reportValidity()) return;
  if (schedule.error) {
    $("#form-message").textContent = schedule.error;
    return;
  }
  const button = $("#create-button");
  button.disabled = true;
  $("#form-message").textContent = "";
  const payload = Object.fromEntries(new FormData(form).entries());
  payload.weekdays = [...document.querySelectorAll('input[name="weekdays"]:checked')].map((input) => Number(input.value));
  payload.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  try {
    const result = await request("api/trainer/classes.php", {
      method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": api.csrfToken }, body: JSON.stringify(payload),
    });
    $("#form-message").textContent = result.message;
    form.reset();
    $('#class-form [name="capacity"]').value = 12;
    setScheduleDefaults();
    await loadSchedule();
  } catch (error) {
    $("#form-message").textContent = error.message;
  } finally {
    updateRecurrenceSummary();
  }
});

$("#refresh").addEventListener("click", () => loadSchedule().catch((error) => announce(error.message)));
$("#class-filter").addEventListener("change", (event) => {
  activeClassFilter = event.currentTarget.value;
  renderClasses();
});
$("#class-form").addEventListener("input", updateRecurrenceSummary);
$("#class-form").addEventListener("change", updateRecurrenceSummary);
$("#cancel-dialog-close").addEventListener("click", () => { pendingCancelId = null; $("#cancel-dialog").close(); });
$("#cancel-dialog-confirm").addEventListener("click", confirmCancel);
$("#cancel-dialog").addEventListener("cancel", () => { pendingCancelId = null; });
$("#logout").addEventListener("click", async () => {
  try {
    await request("api/auth/logout.php", { method: "POST", headers: { "X-CSRF-Token": api.csrfToken } });
    window.navigateWithLoader("login.html");
  } catch (error) { announce(error.message); }
});
window.addEventListener("smart-gym-language-change", rerenderForLanguage);

(async function initialize() {
  const skeleton = document.querySelector("[data-skeleton-screen]");
  try {
    const session = await request("api/auth/session.php");
    api.csrfToken = session.csrf_token;
    if (!session.user) {
      window.navigateWithLoader("login.html");
      return;
    }
    if (!["TRAINER", "ADMIN"].includes(session.user.role)) {
      window.navigateWithLoader(session.user.role === "STAFF" ? "staff.html" : "member.html");
      return;
    }
    api.user = session.user;
    classReminderScheduler = window.createClassReminderScheduler?.({ userId: session.user.id, role: "trainer" }) || null;
    const fullName = session.user.full_name || `${session.user.first_name} ${session.user.last_name}`.trim();
    $("#trainer-name").textContent = fullName;
    $("#trainer-avatar").textContent = fullName.charAt(0).toUpperCase() || "T";
    window.updateProfileTrigger?.(session.user);
    setScheduleDefaults();
    await loadSchedule();
  } catch (error) {
    announce(error.message);
    $("#class-list").replaceChildren();
    const message = document.createElement("p");
    message.className = "muted";
    message.textContent = error.message;
    $("#class-list").append(message);
  } finally {
    if (skeleton) skeleton.classList.add("is-hidden");
  }
})();
