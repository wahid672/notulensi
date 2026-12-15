const loginView = document.getElementById("loginView");
const recorderView = document.getElementById("recorderView");
const idleBox = document.getElementById("idleBox");
const recordingBox = document.getElementById("recordingBox");
const uploadingBox = document.getElementById("uploadingBox");
const statusMsg = document.getElementById("statusMsg");
const userLabel = document.getElementById("userLabel");
const openDash = document.getElementById("openDash");
const timerDisplay = document.getElementById("timerDisplay");

let defaultServerUrl = "https://notulensi.wahidalimudin.web.id";
let pollTimer = null;

function showMsg(text, ok = false) {
  if (!text) {
    statusMsg.classList.add("hidden");
    return;
  }
  statusMsg.textContent = text;
  statusMsg.className = `msg ${ok ? "ok" : "err"}`;
}

function fmtSec(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(Math.floor(sec % 60)).padStart(2, "0");
  return `${m}:${s}`;
}

async function loadDefaultConfig() {
  try {
    const res = await fetch(chrome.runtime.getURL("config.json"));
    const cfg = await res.json();
    if (cfg.server_url) defaultServerUrl = cfg.server_url.replace(/\/+$/, "");
  } catch {
    // keep fallback
  }
}

async function refreshUI() {
  const stored = await chrome.storage.local.get(["token", "email", "serverUrl"]);
  const serverUrl = (stored.serverUrl || defaultServerUrl).replace(/\/+$/, "");
  openDash.href = serverUrl;
  document.getElementById("serverUrl").value = serverUrl;

  if (!stored.token) {
    userLabel.textContent = "Not signed in";
    loginView.classList.remove("hidden");
    recorderView.classList.add("hidden");
    return;
  }

  userLabel.textContent = stored.email || "Signed in";
  loginView.classList.add("hidden");
  recorderView.classList.remove("hidden");

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) {
    document.getElementById("tabTitle").textContent = `Tab: ${tab.title || tab.url}`;
    if (!document.getElementById("meetingTitle").value && tab.title) {
      document.getElementById("meetingTitle").value = tab.title.replace(" - Google Meet", "");
    }
  }

  const state = await chrome.runtime.sendMessage({ type: "GET_STATE" });
  if (state.recording) {
    idleBox.classList.add("hidden");
    uploadingBox.classList.add("hidden");
    recordingBox.classList.remove("hidden");
    timerDisplay.textContent = fmtSec((Date.now() - state.startedAt) / 1000);
  } else if (state.uploading) {
    idleBox.classList.add("hidden");
    recordingBox.classList.add("hidden");
    uploadingBox.classList.remove("hidden");
  } else {
    recordingBox.classList.add("hidden");
    uploadingBox.classList.add("hidden");
    idleBox.classList.remove("hidden");
    if (state.lastError) {
      showMsg(state.lastError, false);
    } else if (state.lastResult) {
      showMsg(`Uploaded "${state.lastResult.title}"! Transcribing on server.`, true);
    }
  }
}

document.getElementById("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  showMsg("");
  const serverUrl = document.getElementById("serverUrl").value.trim().replace(/\/+$/, "");
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;

  try {
    const res = await fetch(`${serverUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Login failed (${res.status})`);

    await chrome.storage.local.set({
      token: data.token,
      email: data.user?.email || email,
      serverUrl,
    });
    await refreshUI();
  } catch (err) {
    showMsg(err.message || "Login failed", false);
  }
});

document.getElementById("startBtn").addEventListener("click", async () => {
  showMsg("");
  const stored = await chrome.storage.local.get(["token", "serverUrl"]);
  const serverUrl = (stored.serverUrl || defaultServerUrl).replace(/\/+$/, "");
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) {
    showMsg("No active tab found", false);
    return;
  }

  const includeMic = document.getElementById("includeMic").checked;
  if (includeMic) {
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      mic.getTracks().forEach((t) => t.stop());
    } catch {
      // Proceed even if mic permission denied
    }
  }

  try {
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
    const resp = await chrome.runtime.sendMessage({
      type: "START_RECORDING",
      tabId: tab.id,
      streamId,
      includeMic,
      serverUrl,
      token: stored.token,
      title: document.getElementById("meetingTitle").value.trim(),
      language: document.getElementById("language").value,
    });
    if (!resp.ok) throw new Error(resp.error || "Failed to start recording");
    await refreshUI();
  } catch (err) {
    showMsg(err.message || "Could not capture tab audio", false);
  }
});

document.getElementById("stopBtn").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "STOP_RECORDING" });
  await refreshUI();
});

document.getElementById("logoutBtn").addEventListener("click", async () => {
  await chrome.storage.local.remove(["token", "email"]);
  showMsg("");
  await refreshUI();
});

(async () => {
  await loadDefaultConfig();
  await refreshUI();
  pollTimer = setInterval(() => void refreshUI(), 800);
})();
