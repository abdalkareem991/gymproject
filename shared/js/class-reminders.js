(() => {
  const formatTime = (date) => new Intl.DateTimeFormat(
    document.documentElement.lang === "ar" ? "ar-JO" : "en-GB",
    { hour: "numeric", minute: "2-digit" },
  ).format(date);

  function reminderText(type, event, start) {
    const language = document.documentElement.lang === "ar" ? "ar" : "en";
    const key = type === "TODAY" ? "classReminderToday" : "classReminderSoon";
    const fallback = type === "TODAY" ? "You have {title} today at {time}." : "{title} starts in 30 minutes, at {time}.";
    const template = window.smartGymTranslations?.[language]?.[key] || fallback;
    return template.replace("{title}", event.title || "Group class").replace("{time}", formatTime(start));
  }

  function reminderStack() {
    let stack = document.querySelector("[data-class-reminder-stack]");
    if (!stack) {
      stack = document.createElement("div");
      stack.className = "class-reminder-stack";
      stack.dataset.classReminderStack = "true";
      stack.setAttribute("role", "status");
      stack.setAttribute("aria-live", "polite");
      document.body.append(stack);
    }
    return stack;
  }

  function showReminder(type, event, start) {
    const language = document.documentElement.lang === "ar" ? "ar" : "en";
    const titleKey = type === "TODAY" ? "classReminderTodayTitle" : "classReminderSoonTitle";
    const titleFallback = type === "TODAY" ? "Today's class" : "Class starts soon";
    const item = document.createElement("article");
    item.className = "class-reminder-toast";
    const copy = document.createElement("div");
    const heading = document.createElement("strong");
    heading.textContent = window.smartGymTranslations?.[language]?.[titleKey] || titleFallback;
    const message = document.createElement("p");
    message.textContent = reminderText(type, event, start);
    const dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.className = "class-reminder-dismiss";
    dismiss.textContent = window.smartGymTranslations?.[language]?.classReminderDismiss || (language === "ar" ? "إغلاق" : "Dismiss");
    dismiss.addEventListener("click", () => item.remove());
    copy.append(heading, message);
    item.append(copy, dismiss);
    reminderStack().append(item);
  }

  window.createClassReminderScheduler = ({ userId, role }) => {
    const storageKey = `pu-class-reminders:${role}:${userId}`;
    const handled = new Set();
    let events = [];

    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "[]");
      for (const entry of saved) handled.add(entry);
    } catch {
      // In-memory deduplication still prevents repeated reminders during this page session.
    }

    const hasHandled = (key) => handled.has(key);
    const markHandled = (key) => {
      handled.add(key);
      try {
        const entries = [...handled].slice(-500);
        localStorage.setItem(storageKey, JSON.stringify(entries));
      } catch {
        // Keep reminders functional when browser storage is unavailable.
      }
    };

    const scan = () => {
      const now = new Date();
      for (const event of events) {
        if (event.status === "CANCELLED" || event.status === "COMPLETED") continue;
        if (event.booking_status && event.booking_status !== "BOOKED") continue;
        if (Object.hasOwn(event, "my_booking_status") && event.my_booking_status !== "BOOKED") continue;
        const start = window.parseApiDate?.(event.starts_at);
        if (!start || start <= now) continue;

        const isToday = start.getFullYear() === now.getFullYear()
          && start.getMonth() === now.getMonth()
          && start.getDate() === now.getDate();
        const reminders = [];
        if (isToday) reminders.push(["TODAY", new Date(start.getFullYear(), start.getMonth(), start.getDate())]);
        if (now >= new Date(start.getTime() - 30 * 60 * 1000)) reminders.push(["SOON", new Date(start.getTime() - 30 * 60 * 1000)]);

        for (const [type] of reminders) {
          const key = `${event.id || event.class_id}:${type}:${start.toISOString().slice(0, 10)}`;
          if (hasHandled(key)) continue;
          markHandled(key);
          showReminder(type, event, start);
        }
      }
    };

    const timer = window.setInterval(scan, 15000);
    document.addEventListener("visibilitychange", scan);
    window.addEventListener("focus", scan);
    return {
      update(nextEvents) {
        events = Array.isArray(nextEvents) ? nextEvents : [];
        scan();
      },
      destroy() {
        window.clearInterval(timer);
        document.removeEventListener("visibilitychange", scan);
        window.removeEventListener("focus", scan);
      },
    };
  };
})();
