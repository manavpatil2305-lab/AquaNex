let isLive = false;
let voiceEnabled = true;
let espBaseUrl = "http://192.168.4.1";
let simScene = "normal";
let lastSpoken = "Maxxy online. AquaNex water automation ready.";
let lastAlertKey = "";
let timer = null;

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

function speakMaxxy(message, force = false) {
  lastSpoken = message;
  maxxySpeech.textContent = message;
  if (!voiceEnabled && !force) return;
  if (!("speechSynthesis" in window)) return;

  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(message);
  utter.rate = 1.05;
  utter.pitch = 1.0;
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
  if (eventLog.children.length > 25) eventLog.lastChild.remove();
}

function renderUI() {
  levelVal.textContent = state.level_cm.toFixed(1);
  riseRateVal.textContent = `${state.rise_rate_cm_s >= 0 ? "+" : ""}${state.rise_rate_cm_s.toFixed(2)} cm/s`;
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
  riskText.textContent = `SYSTEM ${state.risk_level}`;
}

function evaluateAutomation() {
  let alertKey = "NORMAL";

  if (state.leak_detected) {
    state.risk_level = "CRITICAL";
    riskReason.textContent = "Water leak detected! Pump shut off automatically.";
    if (state.mode === "AUTO") state.pump_on = false;
    alertKey = "LEAK_CRITICAL";
  } else if (state.level_cm >= 25 || state.rise_rate_cm_s >= 1.2) {
    state.risk_level = "CRITICAL";
    riskReason.textContent = "Rapid water surge! Auto-drainage pump engaged.";
    if (state.mode === "AUTO") state.pump_on = true;
    alertKey = "SURGE_CRITICAL";
  } else if (state.level_cm >= 18) {
    state.risk_level = "WARNING";
    riskReason.textContent = "Water level rising above safe threshold.";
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
    if (alertKey === "LEAK_CRITICAL") {
      logEvent("CRITICAL: Water leak detected — pump turned OFF", "crit");
      speakMaxxy("Alert! Water leak detected. Pump turned off for safety.");
    } else if (alertKey === "SURGE_CRITICAL") {
      logEvent("CRITICAL: Rapid water surge — drainage pump ON", "crit");
      speakMaxxy("Critical alert! Rapid water rise detected. Activating drainage pump.");
    } else if (alertKey === "RISE_WARNING") {
      logEvent("WARNING: Water level rising", "warn");
      speakMaxxy("Warning. Water level is rising. Monitoring closely.");
    } else {
      logEvent("System returned to NORMAL state");
    }
  }
}

function stepSimulation() {
  if (simScene === "normal") {
    state.level_cm = 11 + Math.random() * 1.5;
    state.rise_rate_cm_s = 0.04;
    state.leak_detected = false;
  } else if (simScene === "rise") {
    state.level_cm = Math.min(24, state.level_cm + 0.7);
    state.rise_rate_cm_s = 0.7;
    state.leak_detected = false;
  } else if (simScene === "surge") {
    state.level_cm = Math.min(30, state.level_cm + 1.8);
    state.rise_rate_cm_s = 1.8;
    state.leak_detected = false;
  } else if (simScene === "leak") {
    state.leak_detected = true;
    state.rise_rate_cm_s = 0.25;
  }

  state.flow_lpm = state.pump_on ? 2.5 + Math.random() * 0.4 : 0.0;
  state.total_liters += state.flow_lpm / 60;

  evaluateAutomation();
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

// Voice controls
voiceToggleBtn.addEventListener("click", () => {
  voiceEnabled = !voiceEnabled;
  voiceToggleBtn.textContent = voiceEnabled ? "VOICE ON" : "VOICE MUTED";
  voiceToggleBtn.classList.toggle("active-pill", voiceEnabled);
  if (voiceEnabled) speakMaxxy("Maxxy voice alerts enabled.", true);
});

testVoiceBtn.addEventListener("click", () => {
  speakMaxxy("Maxxy reporting. AquaNex water monitoring and pump automation is active.", true);
});

repeatAlertBtn.addEventListener("click", () => {
  speakMaxxy(lastSpoken, true);
});

// Scenario & control events
document.querySelectorAll(".chip").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".chip").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    simScene = btn.dataset.scene;
    logEvent(`Scenario set to ${simScene.toUpperCase()}`);
  });
});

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
  const statusWord = state.pump_on ? "on" : "off";
  logEvent(`Pump turned ${statusWord.toUpperCase()}`, "warn");
  speakMaxxy(`Water pump turned ${statusWord}.`);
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

document.getElementById("clearLogBtn").addEventListener("click", () => {
  eventLog.innerHTML = "";
});

logEvent("AquaNex + Maxxy initialized in Simulation Mode");
renderUI();
startLoop();