const DEFAULTS = {
  pomodoro: 25,
  short: 5,
  long: 15,
  cyclesUntilLong: 4,
  dailyGoal: 8,
  vibrate: true,
  autoStartBreaks: true,
  autoStartPomodoros: false,
  showNotification: true,
  keepAwake: true,
  notificationSound: false,
  alarmSound: true,
  mode: "pomodoro",
  completedInCycle: 0,
  history: {}
};

let settings = loadSettings();
let timer = {
  running: false,
  remaining: settings[settings.mode] * 60,
  total: settings[settings.mode] * 60,
  mode: settings.mode,
  interval: null
};

let wakeLock = null;
let customAudioUrl = null;
let audio = new Audio();

const $ = (id) => document.getElementById(id);
const pages = [...document.querySelectorAll(".page")];

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem("pomodoroSettings") || "{}");
    return { ...DEFAULTS, ...saved };
  } catch {
    return { ...DEFAULTS };
  }
}

function saveSettingsToStorage() {
  localStorage.setItem("pomodoroSettings", JSON.stringify(settings));
}

function minutesFor(mode) {
  return settings[mode] || DEFAULTS[mode];
}

function showPage(id) {
  pages.forEach(p => p.classList.toggle("active", p.id === id));
  if (id === "trackerPage") renderTracker();
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60).toString().padStart(2, "0");
  const s = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

function renderDots() {
  const x = Math.max(1, Number(settings.cyclesUntilLong) || 4);
  const container = $("sessionDots");
  container.style.setProperty("--dot-columns", x);
  container.innerHTML = "";

  // 2x dots, matching the visual concept in the reference screens.
  for (let i = 0; i < x * 2; i++) {
    const dot = document.createElement("div");
    dot.className = "session-dot";
    if (i < settings.completedInCycle) dot.classList.add("completed");
    container.appendChild(dot);
  }
}

function renderTimer() {
  const progress = timer.total ? (timer.total - timer.remaining) / timer.total : 0;
  $("timerRing").style.setProperty("--progress", `${progress * 360}deg`);
  $("timerProgress").style.background =
    `conic-gradient(rgba(255,255,255,.10) 0deg ${progress * 360}deg, transparent ${progress * 360}deg)`;

  $("timerButton").textContent = timer.running ? "⏸" : "▶";
  $("timerButton").setAttribute("aria-label", timer.running ? "Pause timer" : "Start timer");

  const label = timer.mode === "pomodoro" ? "POMODORO" :
                timer.mode === "short" ? "SHORT BREAK" : "LONG BREAK";
  $("timerLabel").innerHTML = `${label} <span>${minutesFor(timer.mode)} MIN</span>`;

  $("homePomodoro").textContent = settings.pomodoro;
  $("homeShort").textContent = settings.short;
  $("homeLong").textContent = settings.long;

  document.querySelectorAll(".mode-option").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.mode === timer.mode);
  });

  renderDots();
}

function setMode(mode, reset = true) {
  timer.mode = mode;
  settings.mode = mode;
  if (reset) {
    timer.remaining = minutesFor(mode) * 60;
    timer.total = timer.remaining;
    timer.running = false;
    clearInterval(timer.interval);
  }
  saveSettingsToStorage();
  renderTimer();
}

function startTimer() {
  if (timer.running) return;
  timer.running = true;
  renderTimer();
  acquireWakeLock();

  timer.interval = setInterval(() => {
    timer.remaining--;
    renderTimer();

    if (timer.remaining <= 0) {
      clearInterval(timer.interval);
      timer.running = false;
      completeSession();
    }
  }, 1000);
}

function pauseTimer() {
  timer.running = false;
  clearInterval(timer.interval);
  releaseWakeLock();
  renderTimer();
}

function resetTimer() {
  clearInterval(timer.interval);
  timer.running = false;
  timer.remaining = minutesFor(timer.mode) * 60;
  timer.total = timer.remaining;
  releaseWakeLock();
  renderTimer();
}

function completeSession() {
  const completedAt = new Date();

  if (timer.mode === "pomodoro") {
    settings.completedInCycle++;
    const key = localDateKey(completedAt);
    if (!settings.history[key]) settings.history[key] = [];
    settings.history[key].push({
      time: completedAt.toTimeString().slice(0, 5),
      duration: settings.pomodoro
    });

    if (settings.vibrate && navigator.vibrate) {
      navigator.vibrate([180, 80, 180]);
    }

    playCompletionSound();
    notify("Pomodoro completed", "Great work. Time for your next step.");

    const reachedLongBreak = settings.completedInCycle >= settings.cyclesUntilLong;
    if (reachedLongBreak) {
      settings.completedInCycle = 0;
      saveSettingsToStorage();
      setMode("long");
      if (settings.autoStartBreaks) startTimer();
    } else {
      saveSettingsToStorage();
      setMode("short");
      if (settings.autoStartBreaks) startTimer();
    }
  } else {
    playCompletionSound();
    notify("Break finished", "Ready for another Pomodoro?");
    setMode("pomodoro");
    if (settings.autoStartPomodoros) startTimer();
  }
}

function localDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function playCompletionSound() {
  if (!settings.alarmSound) return;
  if (customAudioUrl) {
    audio.src = customAudioUrl;
    audio.currentTime = 0;
    audio.play().catch(() => {});
    return;
  }

  // Short Web Audio chime; works without an external audio file.
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const gain = ctx.createGain();
    gain.gain.value = 0.06;
    gain.connect(ctx.destination);
    [660, 880, 1046].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      osc.connect(gain);
      const start = ctx.currentTime + i * 0.16;
      osc.start(start);
      osc.stop(start + 0.12);
    });
  } catch {}
}

async function notify(title, body) {
  if (!settings.showNotification || !("Notification" in window)) return;
  try {
    if (Notification.permission === "default") {
      await Notification.requestPermission();
    }
    if (Notification.permission === "granted") {
      new Notification(title, { body, tag: "pomodoro-timer" });
    }
  } catch {}
}

async function acquireWakeLock() {
  if (!settings.keepAwake || !("wakeLock" in navigator)) return;
  try {
    wakeLock = await navigator.wakeLock.request("screen");
  } catch {}
}

async function releaseWakeLock() {
  try {
    if (wakeLock) await wakeLock.release();
    wakeLock = null;
  } catch {}
}

function populateSettingsForm() {
  $("pomodoroDuration").value = settings.pomodoro;
  $("shortDuration").value = settings.short;
  $("longDuration").value = settings.long;
  $("cyclesUntilLong").value = settings.cyclesUntilLong;
  $("dailyGoal").value = settings.dailyGoal;

  $("notificationSoundToggle").classList.toggle("selected", settings.notificationSound);
  $("alarmSoundToggle").classList.toggle("selected", settings.alarmSound);

  document.querySelectorAll(".toggle-card").forEach(card => {
    card.classList.toggle("selected", !!settings[card.dataset.setting]);
  });
}

function saveSettings() {
  const values = {
    pomodoro: clampInt($("pomodoroDuration").value, 1, 180),
    short: clampInt($("shortDuration").value, 1, 60),
    long: clampInt($("longDuration").value, 1, 120),
    cyclesUntilLong: clampInt($("cyclesUntilLong").value, 1, 20),
    dailyGoal: clampInt($("dailyGoal").value, 1, 50)
  };

  Object.assign(settings, values);
  saveSettingsToStorage();

  if (!timer.running) {
    timer.remaining = minutesFor(timer.mode) * 60;
    timer.total = timer.remaining;
  }

  renderTimer();
  populateSettingsForm();
  showPage("homePage");
}

function clampInt(value, min, max) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

// -------- Tracker --------

function getDateEntries(key) {
  return Array.isArray(settings.history[key]) ? settings.history[key] : [];
}

function renderTracker() {
  renderDailyChart();
  renderWeeklyChart();
  populateCalendar();
  renderHistory();
}

function renderDailyChart() {
  const chart = $("dailyChart");
  const today = new Date();
  const key = localDateKey(today);
  const entries = getDateEntries(key);

  // Use 24 hourly positions and put a white bar at each completed session time.
  const bars = Array.from({length: 24}, (_, hour) => {
    const sessions = entries.filter(e => parseInt(e.time.split(":")[0], 10) === hour);
    const minutes = sessions.reduce((sum, e) => sum + Number(e.duration || 0), 0);
    return { hour, minutes };
  });

  const max = Math.max(25, ...bars.map(x => x.minutes));
  chart.innerHTML = `
    <div class="daily-bars">
      ${bars.map(x => `
        <div class="daily-bar-wrap" title="${x.hour}:00 — ${x.minutes} min">
          <div class="daily-bar" style="height:${x.minutes ? Math.max(10, (x.minutes/max)*175) : 0}px"></div>
          <div class="daily-time">${String(x.hour).padStart(2,"0")}:00</div>
        </div>
      `).join("")}
    </div>`;
}

function startOfWeek(date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0,0,0,0);
  return d;
}

function renderWeeklyChart() {
  const chart = $("weeklyChart");
  const start = startOfWeek(new Date());
  const data = [];

  for (let i = 0; i < 7; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = localDateKey(d);
    const minutes = getDateEntries(key).reduce((s, e) => s + Number(e.duration || 0), 0);
    data.push({
      label: d.toLocaleDateString(undefined, {weekday:"short"}).slice(0,3),
      hours: minutes / 60
    });
  }

  const max = Math.max(1, ...data.map(d => d.hours));
  chart.innerHTML = data.map(d => `
    <div class="week-day">
      <div class="week-bar-area">
        <div class="week-bar" style="height:${d.hours ? Math.max(10, (d.hours/max)*180) : 0}px"></div>
      </div>
      <div class="week-hours">${d.hours.toFixed(1)}h</div>
      <div class="week-label">${d.label}</div>
    </div>
  `).join("");
}

function populateCalendar() {
  const date = $("historyDate");
  const month = $("historyMonth");
  const year = $("historyYear");
  const today = new Date();

  if (!date.value) date.value = localDateKey(today);

  month.innerHTML = "";
  for (let i = 0; i < 12; i++) {
    const option = document.createElement("option");
    option.value = i;
    option.textContent = new Date(2000, i, 1).toLocaleString(undefined, {month:"long"});
    month.appendChild(option);
  }

  year.innerHTML = "";
  for (let y = today.getFullYear() - 5; y <= today.getFullYear() + 1; y++) {
    const option = document.createElement("option");
    option.value = y;
    option.textContent = y;
    year.appendChild(option);
  }

  month.value = today.getMonth();
  year.value = today.getFullYear();
}

function activeCalendarMode() {
  return document.querySelector(".calendar-tab.active")?.dataset.calendar || "date";
}

function renderHistory() {
  const mode = activeCalendarMode();
  const output = $("historyOutput");

  if (mode === "date") {
    const key = $("historyDate").value || localDateKey(new Date());
    const entries = getDateEntries(key);
    renderHistoryEntries(output, key, entries);
  } else if (mode === "month") {
    const y = Number($("historyYear").value);
    const m = Number($("historyMonth").value);
    let total = 0, sessions = 0;
    Object.entries(settings.history).forEach(([key, entries]) => {
      const [yy, mm] = key.split("-").map(Number);
      if (yy === y && mm === m + 1) {
        sessions += entries.length;
        total += entries.reduce((s,e) => s + Number(e.duration || 0), 0);
      }
    });
    output.innerHTML = `
      <div class="history-row"><span>MONTH</span><strong>${new Date(y,m,1).toLocaleString(undefined,{month:"long"})} ${y}</strong></div>
      <div class="history-row"><span>POMODOROS</span><strong>${sessions}</strong></div>
      <div class="history-row"><span>TIME</span><strong>${formatMinutes(total)}</strong></div>`;
  } else {
    const y = Number($("historyYear").value);
    let total = 0, sessions = 0;
    Object.entries(settings.history).forEach(([key, entries]) => {
      if (Number(key.slice(0,4)) === y) {
        sessions += entries.length;
        total += entries.reduce((s,e) => s + Number(e.duration || 0), 0);
      }
    });
    output.innerHTML = `
      <div class="history-row"><span>YEAR</span><strong>${y}</strong></div>
      <div class="history-row"><span>POMODOROS</span><strong>${sessions}</strong></div>
      <div class="history-row"><span>TIME</span><strong>${formatMinutes(total)}</strong></div>`;
  }
}

function renderHistoryEntries(output, key, entries) {
  if (!entries.length) {
    output.innerHTML = `<div class="empty">No completed Pomodoro sessions recorded for ${key}.</div>`;
    return;
  }
  const total = entries.reduce((s,e) => s + Number(e.duration || 0), 0);
  output.innerHTML = `
    <div class="history-row"><span>DATE</span><strong>${key}</strong></div>
    <div class="history-row"><span>SESSIONS</span><strong>${entries.length}</strong></div>
    <div class="history-row"><span>TOTAL</span><strong>${formatMinutes(total)}</strong></div>
    ${entries.map(e => `<div class="history-row"><span>${e.time}</span><strong>${e.duration} min</strong></div>`).join("")}`;
}

function formatMinutes(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h ${m} min` : `${m} min`;
}

// -------- Events --------

$("timerButton").addEventListener("click", () => {
  timer.running ? pauseTimer() : startTimer();
});

$("timerRing").addEventListener("dblclick", resetTimer);

document.querySelectorAll(".mode-option").forEach(btn => {
  btn.addEventListener("click", () => setMode(btn.dataset.mode));
});

$("menuBtn").addEventListener("click", () => {
  populateSettingsForm();
  showPage("settingsPage");
});

document.querySelectorAll(".back-btn").forEach(btn => {
  btn.addEventListener("click", () => showPage(btn.dataset.page));
});

$("trackerFromSettings").addEventListener("click", () => showPage("trackerPage"));

document.querySelectorAll(".toggle-card").forEach(card => {
  card.addEventListener("click", () => {
    const key = card.dataset.setting;
    settings[key] = !settings[key];
    card.classList.toggle("selected", settings[key]);
  });
});

$("notificationSoundToggle").addEventListener("click", () => {
  settings.notificationSound = !settings.notificationSound;
  $("notificationSoundToggle").classList.toggle("selected", settings.notificationSound);
});

$("alarmSoundToggle").addEventListener("click", () => {
  settings.alarmSound = !settings.alarmSound;
  $("alarmSoundToggle").classList.toggle("selected", settings.alarmSound);
});

$("soundFile").addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  if (customAudioUrl) URL.revokeObjectURL(customAudioUrl);
  customAudioUrl = URL.createObjectURL(file);
  audio.src = customAudioUrl;
  $("soundName").textContent = file.name;
  settings.alarmSound = true;
  $("alarmSoundToggle").classList.add("selected");
});

document.querySelector(".add-sound").addEventListener("click", (e) => {
  if (e.target.tagName !== "INPUT") $("soundFile").click();
});

$("saveSettings").addEventListener("click", saveSettings);

document.querySelectorAll(".calendar-tab").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".calendar-tab").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    const mode = btn.dataset.calendar;
    $("historyDate").style.display = mode === "date" ? "block" : "none";
    $("historyMonth").style.display = mode === "month" ? "block" : (mode === "year" ? "none" : "none");
    $("historyYear").style.display = mode === "date" ? "none" : "block";
    renderHistory();
  });
});

$("historyDate").addEventListener("change", renderHistory);
$("historyMonth").addEventListener("change", renderHistory);
$("historyYear").addEventListener("change", renderHistory);

document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible" && timer.running && settings.keepAwake) {
    await acquireWakeLock();
  }
});

window.addEventListener("beforeunload", releaseWakeLock);

// Initial state
populateSettingsForm();
renderTimer();
populateCalendar();
$("historyDate").style.display = "block";
$("historyMonth").style.display = "none";
$("historyYear").style.display = "none";
