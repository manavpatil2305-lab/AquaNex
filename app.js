let isLive = false;
let voiceEnabled = true;
let espBaseUrl = "http://192.168.4.1";
let simScene = "normal";
let lastSpoken = "Maxxy online. HydroShield water automation ready.";
let lastAlertKey = "";
let pumpOnSeconds = 0;
let warnThreshold = 18;
let critThreshold = 25;
let timer = null;

const levelHistory = [];
const flowHistory = [];
const csvRows = [["timestamp", "level_cm", "rise_rate_cm_s", "flow_lpm", "total_liters", "pump_on", "leak_detected", "sensor_ok", "risk_level"]];

const state = {
  mode: "AUTO",
  pump_on: false,
  level_cm: 12.0,
  rise_rate_cm_s: 0.0,
  flow_lpm: 0.0,
  total_liters: 0.0,
  leak_detected: false,
  risk_level: "NORMAL",
  sensor_ok: true
};

// DOM Elements
const connBadge = document.getElementById("connBadge");
const maxxyDot = document.getElementById("maxxyDot");
const maxxySpeech = document.getElementById("maxxySpeech");
const voiceToggleBtn = document.getElementById("voiceToggleBtn");
const testVoiceBtn = document.getElementById("testVoiceBtn");
const repeatAlertBtn = document.getElementById("repeatAlertBtn");
const toggleLiveBtn = document.getElementById("toggleLiveBtn");
const liveConfig = document.getElementById("liveConfig");
const simPanel = document.getElementById("simPanel");
const espIpInput = document.getElementById("espIpInput");
const connectBtn = document.getElementById("connectBtn");
const statusBanner = document.getElementById("statusBanner");
const riskText = document.getElementById("riskText");
const etaBadge = document.getElementById("etaBadge");
const riskReason = document.getElementById("riskReason");
const levelVal = document.getElementById("levelVal");
const riseRateVal = document.getElementById("riseRateVal");
const flowVal = document.getElementById("flowVal");
const totalVal = document.getElementById("totalVal");
const leakVal = document.getElementById("leakVal");
const sensorVal = document.getElementById("sensorVal");
const modeBtn = document.getElementById("modeBtn");
const pumpBtn = document.getElementById("pumpBtn");
const pumpSub = document.getElementById("pumpSub");
const estopBtn = document.getElementById("estopBtn");
const warnSlider = document.getElementById("warnSlider");
const critSlider = document.getElementById("critSlider");
const warnThreshVal = document.getElementById("warnThreshVal");
const critThreshVal = document.getElementById("critThreshVal");
const eventLog = document.getElementById("eventLog");
const chartCanvas = document.getElementById("telemetryChart");
const ctx = chartCanvas.getContext("2d");

function speakMaxxy(message, force = false) {
  lastSpoken = message;
  maxxySpeech.textContent = message;
  if (!voiceEnabled && !force) return;
  if (!("speechSynthesis" in window)) return;

  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(message);
  utter.rate = 1.05;
  utter.volume = 1.0;
  utter.onstart = () => maxxyDot.classList.add("speaking");
  utter.onend = () => maxxyDot.classList.remove("speaking");
  utter.onerror = () => maxxyDot.classList.remove("speaking");
  window.speechSynthesis.speak(utter);
}

function logEvent(msg, type = "info") {
  const li = document.createElement("li");
  const time = new Date().toLocaleTimeString([], { hour12: false });
  li.textContent = `[${time}] ${msg}`;
  if (type === "warn") li.classList.add("warn");
  if (type === "crit") li.classList.add("crit");
  eventLog.prepend(li);
  if (eventLog.children.length > 30) eventLog.lastChild.remove();
}

function drawChart() {
  const w = chartCanvas.width;
  const h = chartCanvas.height;
  ctx.clearRect(0, 0, w, h);

  // Subtle horizontal grid lines
  ctx.strokeStyle = "rgba(255,255,255,0.06)";
  ctx.lineWidth = 1;
  for (let i = 1; i <= 3; i++) {
    const y = (h / 4) * i;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  if (levelHistory.length < 2) return;
  const stepX = w / 59;

  // Water Level line (Cyan, scaled 0-35 cm)
  ctx.strokeStyle = "#22d3ee";
  ctx.lineWidth = 2;
  ctx.beginPath();
  levelHistory.forEach((v, i) => {
    const x = i * stepX;
    const y = h - Math.min(35, Math.max(0, v)) / 35 * (h - 14) - 7;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Flow Rate line (Green, scaled 0-5 L/min)
  ctx.strokeStyle = "#22c55e";
  ctx.lineWidth = 2;
  ctx.beginPath();
  flowHistory.forEach((v, i) => {
    const x = i * stepX;
    const y = h - Math.min(5, Math.max(0, v)) / 5 * (h - 14) - 7;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

function renderUI() {
  levelVal.textContent = state.sensor_ok ? state.level_cm.toFixed(1) : "--";
  riseRateVal.textContent = state.sensor_ok
    ? `${state.rise_rate_cm_s >= 0 ? "+" : ""}${state.rise_rate_cm_s.toFixed(2)} cm/s`
    : "No echo signal";
  flowVal.textContent = state.flow_lpm.toFixed(1);
  totalVal.textContent = state.total_liters.toFixed(1);

  leakVal.textContent = state.leak_detected ? "LEAK DETECTED" : "DRY";
  leakVal.className = `stat-val small-text ${state.leak_detected ? "bad" : "ok"}`;

  sensorVal.textContent = state.sensor_ok ? "ONLINE" : "DEGRADED";
  sensorVal.className = `stat-val small-text ${state.sensor_ok ? "ok" : "bad"}`;

  modeBtn.textContent = `${state.mode} MODE`;
  modeBtn.className = `mode-pill ${state.mode === "AUTO" ? "auto" : "manual"}`;

  pumpBtn.textContent = state.pump_on ? "ON" : "OFF";
  pumpBtn.className = `switch-btn ${state.pump_on ? "on" : "off"}`;
  pumpSub.textContent = state.mode === "AUTO" ? "Controlled automatically by rules" : "Manual override active";

  statusBanner.className = `banner ${state.risk_level.toLowerCase()}`;
  riskText.textContent = state.sensor_ok ? `SYSTEM ${state.risk_level}` : "DEGRADED / UNCERTAIN";
  drawChart();
}

function evaluateAutomation() {
  let alertKey = "NORMAL";

  // Track pump runtime for dry-run / blockage check
  if (state.pump_on) pumpOnSeconds += 1;
  else pumpOnSeconds = 0;

  // Predictive ETA calculation
  if (state.sensor_ok && state.rise_rate_cm_s > 0.1 && state.level_cm < critThreshold) {
    const secs = Math.max(0, Math.round((critThreshold - state.level_cm) / state.rise_rate_cm_s));
    etaBadge.textContent = `ETA CRIT: ~${secs}s`;
  } else if (state.sensor_ok && state.level_cm >= critThreshold) {
    etaBadge.textContent = "THRESHOLD HIT";
  } else if (!state.sensor_ok) {
    etaBadge.textContent = "SENSOR FAULT";
  } else {
    etaBadge.textContent = "ETA: STABLE";
  }

  // Priority safety rules
  if (!state.sensor_ok) {
    state.risk_level = "WARNING";
    riskReason.textContent = "HC-SR04 sensor timeout or bad reading. Showing degraded status.";
    alertKey = "SENSOR_FAULT";
  } else if (state.leak_detected) {
    state.risk_level = "CRITICAL";
    riskReason.textContent = "Water leak detected! Pump shut off automatically.";
    if (state.mode === "AUTO") state.pump_on = false;
    alertKey = "LEAK_CRITICAL";
  } else if (state.pump_on && state.flow_lpm < 0.2 && pumpOnSeconds >= 4) {
    state.risk_level = "CRITICAL";
    state.pump_on = false;
    pumpOnSeconds = 0;
    riskReason.textContent = "Zero flow while pump running — pipe blockage or dry run detected. Auto-cutoff active.";
    alertKey = "BLOCKAGE_CRITICAL";
  } else if (state.level_cm >= critThreshold || state.rise_rate_cm_s >= 1.2) {
    state.risk_level = "CRITICAL";
    riskReason.textContent = `Rapid surge or level >= ${critThreshold} cm! Auto-drainage pump engaged.`;
    if (state.mode === "AUTO") state.pump_on = true;
    alertKey = "SURGE_CRITICAL";
  } else if (state.level_cm >= warnThreshold) {
    state.risk_level = "WARNING";
    riskReason.textContent = `Water level above warning threshold (${warnThreshold} cm).`;
    if (state.mode === "AUTO") state.pump_on = true;
    alertKey = "RISE_WARNING";
  } else {
    state.risk_level = "NORMAL";
    riskReason.textContent = "All sensors within safe operating limits.";
    if (state.mode === "AUTO") state.pump_on = false;
    alertKey = "NORMAL";
  }

  if (alertKey !== lastAlertKey) {
    lastAlertKey = alertKey;
    if (alertKey === "SENSOR_FAULT") {
      logEvent("DEGRADED: Ultrasonic sensor reading lost", "warn");
      speakMaxxy("Warning. Sensor fault detected. Switching to degraded monitoring mode.");
    } else if (alertKey === "LEAK_CRITICAL") {
      logEvent("CRITICAL: Water leak detected — pump OFF", "crit");
      speakMaxxy("Alert! Water leak detected. Emergency pump cutoff activated.");
    } else if (alertKey === "BLOCKAGE_CRITICAL") {
      logEvent("CRITICAL: Pipe blockage / dry run — pump OFF", "crit");
      speakMaxxy("Critical alert! No water flow detected while pump is running. Possible blockage. Shutting off pump.");
    } else if (alertKey === "SURGE_CRITICAL") {
      logEvent("CRITICAL: Rapid surge — drainage pump ON", "crit");
      speakMaxxy("Critical alert! Rapid water rise detected. Activating drainage pump.");
    } else if (alertKey === "RISE_WARNING") {
      logEvent("WARNING: Water level rising", "warn");
      speakMaxxy("Warning. Water level is rising above threshold.");
    } else {
      logEvent("System returned to NORMAL state");
    }
  }
}

function recordHistory() {
  levelHistory.push(state.sensor_ok ? state.level_cm : 0);
  flowHistory.push(state.flow_lpm);
  if (levelHistory.length > 60) levelHistory.shift();
  if (flowHistory.length > 60) flowHistory.shift();

  csvRows.push([
    new Date().toISOString(),
    state.level_cm.toFixed(2),
    state.rise_rate_cm_s.toFixed(2),
    state.flow_lpm.toFixed(2),
    state.total_liters.toFixed(2),
    state.pump_on,
    state.leak_detected,
    state.sensor_ok,
    state.risk_level
  ]);
  if (csvRows.length > 600) csvRows.splice(1, 1);
}

function stepSimulation() {
  if (simScene === "normal") {
    state.sensor_ok = true;
    state.level_cm = 11 + Math.random() * 1.5;
    state.rise_rate_cm_s = 0.04;
    state.leak_detected = false;
    state.flow_lpm = state.pump_on ? 2.4 + Math.random() * 0.4 : 0.0;
  } else if (simScene === "rise") {
    state.sensor_ok = true;
    state.level_cm = Math.min(critThreshold - 1, state.level_cm + 0.65);
    state.rise_rate_cm_s = 0.65;
    state.leak_detected = false;
    state.flow_lpm = state.pump_on ? 2.5 + Math.random() * 0.4 : 0.0;
  } else if (simScene === "surge") {
    state.sensor_ok = true;
    state.level_cm = Math.min(32, state.level_cm + 1.8);
    state.rise_rate_cm_s = 1.8;
    state.leak_detected = false;
    state.flow_lpm = state.pump_on ? 3.2 + Math.random() * 0.4 : 0.0;
  } else if (simScene === "leak") {
    state.sensor_ok = true;
    state.leak_detected = true;
    state.rise_rate_cm_s = 0.25;
    state.flow_lpm = 0.0;
  } else if (simScene === "blockage") {
    state.sensor_ok = true;
    state.leak_detected = false;
    state.pump_on = true;
    state.flow_lpm = 0.0; // Triggers dry-run / blockage cutoff after 4s
  } else if (simScene === "fault") {
    state.sensor_ok = false;
    state.rise_rate_cm_s = 0.0;
    state.flow_lpm = 0.0;
  }

  state.total_liters += state.flow_lpm / 60;
  evaluateAutomation();
  recordHistory();
  renderUI();
}

async function pollESP32() {
  try {
    const res = await fetch(`${espBaseUrl}/api/status`, { cache: "no-store" });
    const data = await res.json();
    Object.assign(state, data);
    connBadge.textContent = "ESP32 LIVE";
    connBadge.className = "badge live";
    evaluateAutomation();
    recordHistory();
    renderUI();
  } catch (err) {
    connBadge.textContent = "OFFLINE";
    connBadge.className = "badge err";
  }
}

async function sendCommand(endpoint, payload) {
  if (!isLive) return;
  try {
    await fetch(`${espBaseUrl}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
  } catch (err) {
    logEvent("Failed to send command to ESP32", "crit");
  }
}

function startLoop() {
  clearInterval(timer);
  timer = setInterval(isLive ? pollESP32 : stepSimulation, 1000);
}

// Calibration sliders
warnSlider.addEventListener("input", () => {
  warnThreshold = Number(warnSlider.value);
  if (warnThreshold >= critThreshold) {
    critThreshold = warnThreshold + 1;
    critSlider.value = critThreshold;
    critThreshVal.textContent = critThreshold;
  }
  warnThreshVal.textContent = warnThreshold;
});

critSlider.addEventListener("input", () => {
  critThreshold = Number(critSlider.value);
  if (critThreshold <= warnThreshold) {
    warnThreshold = Math.max(5, critThreshold - 1);
    warnSlider.value = warnThreshold;
    warnThreshVal.textContent = warnThreshold;
  }
  critThreshVal.textContent = critThreshold;
});

// CSV export
document.getElementById("exportCsvBtn").addEventListener("click", () => {
  const csvContent = csvRows.map(r => r.join(",")).join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `HydroShield_telemetry_${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  logEvent("Telemetry exported to CSV");
});

// Voice controls
voiceToggleBtn.addEventListener("click", () => {
  voiceEnabled = !voiceEnabled;
  voiceToggleBtn.textContent = voiceEnabled ? "VOICE ON" : "VOICE MUTED";
  voiceToggleBtn.classList.toggle("active-pill", voiceEnabled);
  if (voiceEnabled) speakMaxxy("Maxxy voice alerts enabled.", true);
});

testVoiceBtn.addEventListener("click", () => {
  speakMaxxy("Maxxy reporting. HydroShield water monitoring and pump automation is active.", true);
});

repeatAlertBtn.addEventListener("click", () => speakMaxxy(lastSpoken, true));

// Demo scenarios
document.querySelectorAll(".chip").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".chip").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    simScene = btn.dataset.scene;
    if (simScene === "blockage") pumpOnSeconds = 0;
    logEvent(`Scenario set to ${simScene.toUpperCase()}`);
  });
});

// Controls
modeBtn.addEventListener("click", () => {
  state.mode = state.mode === "AUTO" ? "MANUAL" : "AUTO";
  logEvent(`Mode switched to ${state.mode}`);
  speakMaxxy(`${state.mode} mode activated.`);
  sendCommand("/api/control", { mode: state.mode, pump_on: state.pump_on });
  renderUI();
});

pumpBtn.addEventListener("click", () => {
  state.mode = "MANUAL";
  state.pump_on = !state.pump_on;
  const word = state.pump_on ? "on" : "off";
  logEvent(`Pump turned ${word.toUpperCase()}`, "warn");
  speakMaxxy(`Water pump turned ${word}.`);
  sendCommand("/api/control", { mode: state.mode, pump_on: state.pump_on });
  renderUI();
});

estopBtn.addEventListener("click", () => {
  state.mode = "MANUAL";
  state.pump_on = false;
  logEvent("EMERGENCY CUTOFF triggered", "crit");
  speakMaxxy("Emergency cutoff activated. Pump stopped immediately.", true);
  sendCommand("/api/control", { mode: "MANUAL", pump_on: false });
  renderUI();
});

toggleLiveBtn.addEventListener("click", () => {
  isLive = !isLive;
  liveConfig.classList.toggle("hidden", !isLive);
  simPanel.classList.toggle("hidden", isLive);
  toggleLiveBtn.textContent = isLive ? "Switch to Simulation" : "Switch to Live ESP32";
  connBadge.textContent = isLive ? "CONNECTING..." : "SIMULATION";
  connBadge.className = `badge ${isLive ? "live" : "sim"}`;
  startLoop();
});

connectBtn.addEventListener("click", () => {
  espBaseUrl = espIpInput.value.trim().replace(/\/$/, "");
  logEvent(`Connecting to ${espBaseUrl}`);
  pollESP32();
});

document.getElementById("clearLogBtn").addEventListener("click", () => eventLog.innerHTML = "");

logEvent("HydroShield + Maxxy full suite initialized in Simulation Mode");
renderUI();
startLoop();