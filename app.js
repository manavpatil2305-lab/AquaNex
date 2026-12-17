let isLive = false;
let espBaseUrl = "http://192.168.4.1";
let simScene = "normal";
let timer = null;

// Shared state matching your ESP32 JSON contract
const state = {
  mode: "AUTO",          // "AUTO" or "MANUAL"
  pump_on: false,
  level_cm: 12.0,
  rise_rate_cm_s: 0.0,
  flow_lpm: 0.0,
  total_liters: 0.0,
  leak_detected: false,
  risk_level: "NORMAL",  // "NORMAL" | "WARNING" | "CRITICAL"
  sensor_ok: true
};

// DOM References
const connBadge = document.getElementById("connBadge");
const toggleLiveBtn = document.getElementById("toggleLiveBtn");
const liveConfig = document.getElementById("liveConfig");
const simPanel = document.getElementById("simPanel");
const espIpInput = document.getElementById("espIpInput");
const connectBtn = document.getElementById("connectBtn");
const statusBanner = document.getElementById("statusBanner");
const riskText = document.getElementById("riskText");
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
const eventLog = document.getElementById("eventLog");

function logEvent(msg, type = "info") {
  const li = document.createElement("li");
  const time = new Date().toLocaleTimeString([], { hour12: false });
  li.textContent = `[${time}] ${msg}`;
  if (type === "warn") li.classList.add("warn");
  if (type === "crit") li.classList.add("crit");
  eventLog.prepend(li);
  if (eventLog.children.length > 25) eventLog.lastChild.remove();
}

function renderUI() {
  levelVal.textContent = state.level_cm.toFixed(1);
  riseRateVal.textContent = `${state.rise_rate_cm_s >= 0 ? "+" : ""}${state.rise_rate_cm_s.toFixed(2)} cm/s`;
  flowVal.textContent = state.flow_lpm.toFixed(1);
  totalVal.textContent = state.total_liters.toFixed(1);

  leakVal.textContent = state.leak_detected ? "WET / LEAK" : "DRY";
  leakVal.className = `stat-val small-text ${state.leak_detected ? "bad" : "ok"}`;

  sensorVal.textContent = state.sensor_ok ? "ONLINE" : "DEGRADED";
  sensorVal.className = `stat-val small-text ${state.sensor_ok ? "ok" : "bad"}`;

  modeBtn.textContent = `${state.mode} MODE`;
  modeBtn.className = `mode-pill ${state.mode === "AUTO" ? "auto" : "manual"}`;

  pumpBtn.textContent = state.pump_on ? "ON" : "OFF";
  pumpBtn.className = `switch-btn ${state.pump_on ? "on" : "off"}`;
  pumpSub.textContent = state.mode === "AUTO" ? "Controlled automatically by rules" : "Manual override enabled";

  statusBanner.className = `banner ${state.risk_level.toLowerCase()}`;
  riskText.textContent = `SYSTEM ${state.risk_level}`;
}

// Automation Rules Engine (used in Simulation Mode)
function evaluateAutomation() {
  let prevRisk = state.risk_level;

  if (state.leak_detected) {
    state.risk_level = "CRITICAL";
    riskReason.textContent = "Leak / Overflow detected! Emergency pump cutoff active.";
    if (state.mode === "AUTO") state.pump_on = false;
  } else if (state.level_cm >= 25 || state.rise_rate_cm_s >= 1.2) {
    state.risk_level = "CRITICAL";
    riskReason.textContent = "Rapid water surge or critical level reached.";
    if (state.mode === "AUTO") state.pump_on = true; // Auto-drainage
  } else if (state.level_cm >= 18) {
    state.risk_level = "WARNING";
    riskReason.textContent = "Water level rising above warning threshold (18 cm).";
    if (state.mode === "AUTO") state.pump_on = true;
  } else {
    state.risk_level = "NORMAL";
    riskReason.textContent = "All sensors within safe operating limits.";
    if (state.mode === "AUTO") state.pump_on = false;
  }

  if (prevRisk !== state.risk_level) {
    logEvent(`Status changed to ${state.risk_level}`, state.risk_level === "CRITICAL" ? "crit" : "warn");
  }
}

// Simulation Loop (1s interval)
function stepSimulation() {
  if (simScene === "normal") {
    state.level_cm = 10 + Math.random() * 2;
    state.rise_rate_cm_s = 0.05;
    state.leak_detected = false;
  } else if (simScene === "rise") {
    state.level_cm = Math.min(24, state.level_cm + 0.6);
    state.rise_rate_cm_s = 0.6;
    state.leak_detected = false;
  } else if (simScene === "surge") {
    state.level_cm = Math.min(30, state.level_cm + 1.6);
    state.rise_rate_cm_s = 1.6;
    state.leak_detected = false;
  } else if (simScene === "leak") {
    state.leak_detected = true;
    state.rise_rate_cm_s = 0.2;
  }

  state.flow_lpm = state.pump_on ? 2.4 + Math.random() * 0.4 : 0.0;
  state.total_liters += state.flow_lpm / 60;

  evaluateAutomation();
  renderUI();
}

// Live ESP32 Polling (Tomorrow)
async function pollESP32() {
  try {
    const res = await fetch(`${espBaseUrl}/api/status`, { cache: "no-store" });
    const data = await res.json();
    Object.assign(state, data);
    connBadge.textContent = "ESP32 LIVE";
    connBadge.className = "badge live";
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
    logEvent("Failed to reach ESP32", "crit");
  }
}

function startLoop() {
  clearInterval(timer);
  timer = setInterval(isLive ? pollESP32 : stepSimulation, 1000);
}

// UI Events
document.querySelectorAll(".chip").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".chip").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    simScene = btn.dataset.scene;
    logEvent(`Scenario switched to: ${simScene.toUpperCase()}`);
  });
});

modeBtn.addEventListener("click", () => {
  state.mode = state.mode === "AUTO" ? "MANUAL" : "AUTO";
  logEvent(`Switched to ${state.mode} mode`);
  sendCommand("/api/control", { mode: state.mode, pump_on: state.pump_on });
  renderUI();
});

pumpBtn.addEventListener("click", () => {
  if (state.mode === "AUTO") {
    state.mode = "MANUAL";
  }
  state.pump_on = !state.pump_on;
  logEvent(`Pump turned ${state.pump_on ? "ON" : "OFF"} manually`, "warn");
  sendCommand("/api/control", { mode: state.mode, pump_on: state.pump_on });
  renderUI();
});

estopBtn.addEventListener("click", () => {
  state.mode = "MANUAL";
  state.pump_on = false;
  logEvent("EMERGENCY STOP triggered!", "crit");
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
  logEvent(`Connecting to ${espBaseUrl}...`);
  pollESP32();
});

document.getElementById("clearLogBtn").addEventListener("click", () => eventLog.innerHTML = "");

logEvent("HydroGuard initialized in Simulation Mode");
renderUI();
startLoop();