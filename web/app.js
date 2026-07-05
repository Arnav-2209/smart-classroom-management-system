const TS_CHANNEL_ID = window.THINGSPEAK_CONFIG?.channelId || "";
const TS_READ_API_KEY = window.THINGSPEAK_CONFIG?.readApiKey || "";
const TS_POLL_MS = 16000;
const CAPACITY = 150;
const SEAT_DOTS = 30;

const firebaseFallback = {
  db: null,
  ref: () => null,
  set: () => Promise.resolve(),
  push: () => null,
  onValue: () => {},
  remove: () => Promise.resolve(),
  update: () => Promise.resolve()
};

const { db, ref, set, onValue, update } = window.firebaseDB || firebaseFallback;

const PATHS = {
  doubts: "classroom/lt04/doubts",
  examMode: "classroom/lt04/examMode",
  alerts: "classroom/lt04/alerts",
  fanThreshold: "classroom/lt04/fanThreshold",
  controls: "classroom/lt04/controls"
};

const demoFeed = {
  field1: "28.5",
  field2: "63",
  field3: "14",
  field4: "1",
  field5: "0",
  field6: "1840",
  field7: "0",
  field8: "0",
  created_at: new Date().toISOString(),
  source: "demo"
};

const sampleDoubts = [
  { desk: 2, text: "Don't understand recursion", time: "2 min ago" },
  { desk: 5, text: "Need help with the circuit diagram", time: "just now" },
  { desk: 1, text: "What is a relay module?", time: "5 min ago", status: "resolved" }
];

const sampleAlerts = [
  { time: "09:00 AM", message: "Session started. Room occupied." },
  { time: "09:34 AM", message: "Temperature moved close to fan threshold.", type: "warning" },
  { time: "10:15 AM", message: "Occupancy refreshed from entrance sensors." }
];

const timelineEvents = [
  { time: "09:00 AM", title: "Session started", detail: "Normal classroom automation is active.", type: "success" },
  { time: "09:34 AM", title: "Cooling rule evaluated", detail: "Temperature is approaching the fan trigger.", type: "warning" },
  { time: "10:15 AM", title: "Occupancy updated", detail: "14 students detected in Room 204.", type: "info" }
];

let currentMode = "normal";
let lastFeed = demoFeed;

function qs(id) {
  return document.getElementById(id);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function setText(id, value) {
  const el = qs(id);
  if (el) el.innerText = String(value);
}

function setMeter(id, percent) {
  const el = qs(id);
  if (el) el.style.width = `${clamp(percent, 0, 100)}%`;
}

function parseFeed(feed) {
  return {
    temperature: Number.parseFloat(feed.field1 || "0"),
    humidity: Number.parseFloat(feed.field2 || "0"),
    occupancy: Number.parseInt(feed.field3 || "0", 10),
    lightOn: feed.field4 === "1",
    fanOn: feed.field5 === "1",
    ldr: Number.parseInt(feed.field6 || "0", 10),
    wifiDevices: Number.parseInt(feed.field7 || "0", 10),
    btDevices: Number.parseInt(feed.field8 || "0", 10)
  };
}

function calculateInsights(feed) {
  const data = parseFeed(feed);
  const occupancyPercent = Math.round((data.occupancy / CAPACITY) * 100);
  const tempPenalty = Math.abs(data.temperature - 25) * 4;
  const humidityPenalty = data.humidity < 40 || data.humidity > 70 ? 12 : Math.abs(data.humidity - 55) * 0.35;
  const crowdPenalty = occupancyPercent > 80 ? 14 : occupancyPercent > 60 ? 7 : 0;
  const comfortScore = Math.round(clamp(100 - tempPenalty - humidityPenalty - crowdPenalty, 0, 100));
  const totalDevices = data.wifiDevices + data.btDevices;

  return {
    ...data,
    occupancyPercent,
    availableSeats: clamp(CAPACITY - data.occupancy, 0, CAPACITY),
    comfortScore,
    comfortLabel: comfortScore >= 85 ? "Excellent" : comfortScore >= 70 ? "Good" : comfortScore >= 55 ? "Watch" : "Poor",
    utilization: occupancyPercent >= 75 ? "High" : occupancyPercent >= 35 ? "Moderate" : "Low",
    readiness: Math.round(clamp((comfortScore * 0.7) + ((100 - occupancyPercent) * 0.2) + 8, 0, 100)),
    lightingState: data.lightOn ? "Auto on" : data.ldr < 2000 ? "Ready" : "Daylight",
    coolingState: data.fanOn ? "Fan running" : data.temperature >= 29 ? "Near trigger" : "Standby",
    energyEstimate: `${data.lightOn || data.fanOn ? 8 : 18}% saved`,
    totalDevices,
    riskLevel: currentMode === "exam" && totalDevices > 0 ? "Elevated risk" : "Low risk"
  };
}

function setConnectionStatus(label, mode = "demo") {
  const chip = qs("tsLastUpdate");
  if (!chip) return;
  chip.innerHTML = "";
  const dot = document.createElement("span");
  chip.append(dot, document.createTextNode(label));
  chip.classList.toggle("live", mode === "live");
}

function updateClock() {
  setText("clock", new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
}

function renderIcons() {
  if (window.lucide) window.lucide.createIcons();
}

function renderSeatMap(occupancy) {
  const map = qs("seatMap");
  if (!map) return;
  const occupiedDots = clamp(Math.round((occupancy / CAPACITY) * SEAT_DOTS), 0, SEAT_DOTS);
  map.innerHTML = "";
  for (let index = 0; index < SEAT_DOTS; index += 1) {
    const seat = document.createElement("span");
    seat.className = `seat-dot ${index < occupiedDots ? "occupied" : ""}`;
    seat.title = index < occupiedDots ? "Occupied zone" : "Available zone";
    map.appendChild(seat);
  }
}

function addTimelineEvent(title, detail, type = "info") {
  const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  timelineEvents.unshift({ time, title, detail, type });
  if (timelineEvents.length > 6) timelineEvents.pop();
  renderTimeline();
}

function renderTimeline() {
  const timeline = qs("activityTimeline");
  if (!timeline) return;
  timeline.innerHTML = "";
  for (const event of timelineEvents) {
    const item = document.createElement("div");
    item.className = `timeline-item ${event.type}`;
    const time = document.createElement("time");
    time.innerText = event.time;
    const body = document.createElement("div");
    const title = document.createElement("strong");
    title.innerText = event.title;
    const detail = document.createElement("span");
    detail.innerText = event.detail;
    body.append(title, detail);
    item.append(time, body);
    timeline.appendChild(item);
  }
  setText("timelineCount", `${timelineEvents.length} events`);
}

function createDoubtItem(doubt, key) {
  const item = document.createElement("div");
  const isResolved = doubt.status === "resolved" || doubt.resolved;
  item.className = `doubt-item ${isResolved ? "resolved" : ""}`;

  const body = document.createElement("div");
  const desk = document.createElement("h4");
  desk.innerText = `Desk ${doubt.desk}`;
  const text = document.createElement("p");
  text.innerText = doubt.text || "(waiting for text...)";
  const meta = document.createElement("small");
  meta.innerText = isResolved ? "Resolved" : formatTime(doubt.time);
  body.append(desk, text, meta);
  item.appendChild(body);

  if (!isResolved) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "resolve-btn";
    button.innerText = "Resolve";
    button.addEventListener("click", () => {
      if (key) update(ref(db, `${PATHS.doubts}/${key}`), { status: "resolved" });
      addTimelineEvent("Doubt resolved", `Desk ${doubt.desk} marked complete.`, "success");
    });
    item.appendChild(button);
  }

  return item;
}

function formatTime(value) {
  if (!value) return "just now";
  if (/^\\d+$/.test(String(value))) {
    return new Date(Number.parseInt(String(value), 10)).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return String(value);
}

function createAlertItem(alert) {
  const item = document.createElement("div");
  item.className = `alert-item ${alert.type === "warning" ? "warning" : ""}`;
  const time = document.createElement("time");
  time.innerText = formatTime(alert.time);
  const message = document.createElement("span");
  message.innerText = alert.message || alert.msg || "";
  item.append(time, message);
  return item;
}

function renderSampleDoubts() {
  const list = qs("doubtList");
  if (!list) return;
  list.innerHTML = "";
  sampleDoubts.forEach((doubt) => list.appendChild(createDoubtItem(doubt, null)));
  setText("doubtCount", sampleDoubts.length);
  setText("pendingDoubts", sampleDoubts.filter((doubt) => doubt.status !== "resolved" && !doubt.resolved).length);
}

function renderSampleAlerts() {
  const log = qs("alertsLog");
  if (!log) return;
  log.innerHTML = "";
  sampleAlerts.forEach((alert) => log.appendChild(createAlertItem(alert)));
}

function updateDashboard(feed) {
  lastFeed = feed;
  const insights = calculateInsights(feed);

  setText("temperature", `${insights.temperature.toFixed(1)}°`);
  setText("humidity", `${insights.humidity.toFixed(0)}%`);
  setText("occupancy", insights.occupancy);
  setText("occupancyPercent", `${insights.occupancyPercent}%`);
  setText("availableSeats", insights.availableSeats);
  setText("seatOpenLabel", insights.availableSeats);
  setText("comfortScore", insights.comfortScore);
  setText("comfortScoreRing", insights.comfortScore);
  setText("comfortLabel", insights.comfortLabel);
  setText("utilizationLabel", insights.utilization);
  setText("systemReadiness", `${insights.readiness}%`);
  setText("sensorHealth", TS_CHANNEL_ID ? "Live feed" : "Demo feed");
  setText("riskLevel", insights.riskLevel);
  setText("energyEstimate", insights.energyEstimate);
  setText("examScanState", currentMode === "exam" ? `${insights.totalDevices} devices` : "Idle");
  setText("lightingState", insights.lightingState);
  setText("coolingState", insights.coolingState);
  setText("wifiCount", insights.wifiDevices);
  setText("btCount", insights.btDevices);
  setText("totalDeviceCount", insights.totalDevices);
  setText("humidityInsight", insights.humidity >= 40 && insights.humidity <= 70 ? "Comfortable range" : "Outside comfort band");
  setText("comfortSummary", insights.comfortScore >= 70 ? "Stable environment for active class." : "Needs attention before class continues.");

  const roomStatus = qs("roomStatus");
  if (roomStatus) {
    roomStatus.innerText = insights.occupancy > 0 ? "Occupied" : "Empty";
    roomStatus.classList.toggle("empty", insights.occupancy === 0);
  }

  const ring = qs("comfortRing");
  if (ring) ring.style.setProperty("--score", `${insights.comfortScore * 3.6}deg`);

  const lightToggle = qs("lightToggle");
  const fanToggle = qs("fanToggle");
  if (lightToggle) lightToggle.checked = insights.lightOn;
  if (fanToggle) fanToggle.checked = insights.fanOn;

  setMeter("tempProgress", (insights.temperature / 40) * 100);
  setMeter("humidityProgress", insights.humidity);
  setMeter("occupancyProgress", insights.occupancyPercent);
  setMeter("comfortProgress", insights.comfortScore);
  setMeter("readinessMeter", insights.readiness);
  renderSeatMap(insights.occupancy);
}

async function fetchThingSpeakData() {
  if (!TS_CHANNEL_ID || !TS_READ_API_KEY) {
    setConnectionStatus("Demo mode · add ThingSpeak config for live data", "demo");
    updateDashboard(demoFeed);
    return;
  }

  try {
    const url = `https://api.thingspeak.com/channels/${TS_CHANNEL_ID}/feeds/last.json?api_key=${TS_READ_API_KEY}`;
    const response = await fetch(url);
    if (!response.ok) {
      setConnectionStatus(`ThingSpeak unavailable · HTTP ${response.status}`, "demo");
      return;
    }
    const feed = await response.json();
    updateDashboard(feed);
    if (feed.created_at) {
      const updated = new Date(feed.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      setConnectionStatus(`Live · ${updated}`, "live");
    }
  } catch (error) {
    console.error("[ThingSpeak]", error);
    setConnectionStatus("Offline · showing latest demo state", "demo");
  }
}

function setMode(mode) {
  currentMode = mode;
  const isExam = mode === "exam";
  document.body.classList.toggle("exam-mode", isExam);
  qs("normalModeBtn")?.classList.toggle("active", !isExam);
  qs("examModeBtn")?.classList.toggle("active", isExam);
  setText("modeBadge", isExam ? "Exam mode" : "Normal mode");
  set(ref(db, `${PATHS.examMode}/active`), isExam);
  updateDashboard(lastFeed);
  addTimelineEvent(isExam ? "Exam mode enabled" : "Normal mode enabled", isExam ? "Wireless monitoring panel is active." : "Classroom automation returned to normal.", isExam ? "warning" : "success");
}

function bindControls() {
  qs("normalModeBtn")?.addEventListener("click", () => setMode("normal"));
  qs("examModeBtn")?.addEventListener("click", () => setMode("exam"));

  qs("lightToggle")?.addEventListener("change", (event) => {
    set(ref(db, `${PATHS.controls}/light`), event.target.checked ? "ON" : "OFF");
    addTimelineEvent("Lighting override", event.target.checked ? "Light switched on." : "Light switched off.", "info");
  });

  qs("fanToggle")?.addEventListener("change", (event) => {
    set(ref(db, `${PATHS.controls}/fan`), event.target.checked ? "ON" : "OFF");
    addTimelineEvent("Fan override", event.target.checked ? "Fan switched on." : "Fan switched off.", "info");
  });

  qs("buzzerToggle")?.addEventListener("change", (event) => {
    set(ref(db, `${PATHS.controls}/buzzer`), event.target.checked);
    addTimelineEvent("Buzzer override", event.target.checked ? "Buzzer enabled." : "Buzzer disabled.", "warning");
  });

  qs("thresholdSlider")?.addEventListener("input", (event) => {
    const value = Number.parseInt(event.target.value, 10);
    setText("thresholdValue", value);
    setText("tempThreshold", value);
    set(ref(db, PATHS.fanThreshold), value);
  });

  document.querySelector(".export-btn")?.addEventListener("click", exportReport);
}

function bindFirebase() {
  onValue(ref(db, PATHS.doubts), (snapshot) => {
    const data = snapshot.val();
    const list = qs("doubtList");
    if (!list) return;
    if (!data) {
      renderSampleDoubts();
      return;
    }
    list.innerHTML = "";
    let pending = 0;
    let total = 0;
    for (const [key, doubt] of Object.entries(data)) {
      total += 1;
      if (doubt.status !== "resolved" && !doubt.resolved) pending += 1;
      list.appendChild(createDoubtItem(doubt, key));
    }
    setText("doubtCount", total);
    setText("pendingDoubts", pending);
  });

  onValue(ref(db, PATHS.alerts), (snapshot) => {
    const data = snapshot.val();
    const log = qs("alertsLog");
    if (!log) return;
    if (!data) {
      renderSampleAlerts();
      return;
    }
    log.innerHTML = "";
    Object.values(data).reverse().forEach((alert) => log.appendChild(createAlertItem(alert)));
  });

  onValue(ref(db, PATHS.fanThreshold), (snapshot) => {
    const value = snapshot.val();
    if (value === null) return;
    const slider = qs("thresholdSlider");
    if (slider) slider.value = String(value);
    setText("thresholdValue", value);
    setText("tempThreshold", value);
  });

  onValue(ref(db, PATHS.examMode), (snapshot) => {
    const data = snapshot.val();
    const list = qs("deviceList");
    if (!list) return;
    list.innerHTML = "";
    if (data?.devices?.length) {
      data.devices.forEach((device) => {
        const item = document.createElement("li");
        item.innerText = device;
        list.appendChild(item);
      });
      return;
    }
    const item = document.createElement("li");
    item.innerText = "No wireless devices detected";
    list.appendChild(item);
  });
}

function exportReport() {
  const escapeCsv = (value) => `"${String(value).replaceAll('"', '""')}"`;
  const rows = [
    ["Smart Classroom Command Center", "", ""],
    ["Generated at", new Date().toLocaleString(), ""],
    ["Mode", currentMode, ""],
    ["Metric", "Value", ""],
    ["Temperature", qs("temperature")?.innerText || "", ""],
    ["Humidity", qs("humidity")?.innerText || "", ""],
    ["Occupancy", qs("occupancy")?.innerText || "", ""],
    ["Comfort score", qs("comfortScore")?.innerText || "", ""],
    ["Risk level", qs("riskLevel")?.innerText || "", ""],
    ["Doubts raised", qs("doubtCount")?.innerText || "", ""]
  ];
  const csv = rows.map((row) => row.map(escapeCsv).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "smart-classroom-report.csv";
  link.click();
  URL.revokeObjectURL(url);
}

updateClock();
setInterval(updateClock, 1000);
renderIcons();
renderSampleDoubts();
renderSampleAlerts();
renderTimeline();
updateDashboard(demoFeed);
bindControls();
bindFirebase();
fetchThingSpeakData();
setInterval(fetchThingSpeakData, TS_POLL_MS);
