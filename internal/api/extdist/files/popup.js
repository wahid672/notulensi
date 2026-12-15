const loginView = document.getElementById("loginView");
const recorderView = document.getElementById("recorderView");
const idleBox = document.getElementById("idleBox");
const recordingBox = document.getElementById("recordingBox");
const uploadingBox = document.getElementById("uploadingBox");
const statusMsg = document.getElementById("statusMsg");
const userLabel = document.getElementById("userLabel");
const openDash = document.getElementById("openDash");
const timerDisplay = document.getElementById("timerDisplay");
const captchaQuestionEl = document.getElementById("captchaQuestion");

let defaultServerUrl = "https://notulensi.wahidalimudin.web.id";
let captchaToken = "";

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

async function loadCaptcha(serverUrl) {
  try {
    const res = await fetch(`${serverUrl}/api/auth/captcha`);
    const data = await res.json();
    if (data.question && data.token) {
      captchaToken = data.token;
      captchaQuestionEl.textContent = data.question;
    }
  } catch {
    captchaQuestionEl.textContent = "Offline";
  }
}

async function refreshUI() {
  const stored = await chrome.storage.local.get(["token", "email", "serverUrl"]);
  const serverUrl = (stored.serverUrl || defaultServerUrl).replace(/\/+$/, "");
  openDash.href = serverUrl;
  const serverUrlInput = document.getElementById("serverUrl");
  if (!serverUrlInput.value) serverUrlInput.value = serverUrl;

  if (!stored.token) {
    userLabel.textContent = "Belum masuk";
    loginView.classList.remove("hidden");
    recorderView.classList.add("hidden");
    if (!captchaToken) {
      void loadCaptcha(serverUrl);
    }
    return;
  }

  userLabel.textContent = stored.email || "Masuk";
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
      showMsg(`Berhasil unggah "${state.lastResult.title}"! Sedang diproses.`, true);
    }
  }
}

document.getElementById("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  showMsg("");
  const serverUrl = document.getElementById("serverUrl").value.trim().replace(/\/+$/, "");
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;
  const captchaAnswer = document.getElementById("captchaAnswer").value.trim();

  try {
    const res = await fetch(`${serverUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        password,
        captcha_token: captchaToken,
        captcha_answer: captchaAnswer,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Login gagal (${res.status})`);

    await chrome.storage.local.set({
      token: data.token,
      email: data.user?.email || email,
      serverUrl,
    });
    captchaToken = "";
    await refreshUI();
  } catch (err) {
    showMsg(err.message || "Login gagal", false);
    document.getElementById("captchaAnswer").value = "";
    await loadCaptcha(serverUrl);
  }
});

document.getElementById("startBtn").addEventListener("click", async () => {
  showMsg("");
  const stored = await chrome.storage.local.get(["token", "serverUrl"]);
  const serverUrl = (stored.serverUrl || defaultServerUrl).replace(/\/+$/, "");
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) {
    showMsg("Tab aktif tidak ditemukan", false);
    return;
  }

  const includeMic = document.getElementById("includeMic").checked;
  if (includeMic) {
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      mic.getTracks().forEach((t) => t.stop());
    } catch {
      // Lanjut rekam tab jika mic ditolak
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
    if (!resp.ok) throw new Error(resp.error || "Gagal memulai rekaman");
    await refreshUI();
  } catch (err) {
    showMsg(err.message || "Tidak dapat merekam audio tab", false);
  }
});

document.getElementById("stopBtn").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "STOP_RECORDING" });
  await refreshUI();
});

document.getElementById("logoutBtn").addEventListener("click", async () => {
  await chrome.storage.local.remove(["token", "email"]);
  captchaToken = "";
  showMsg("");
  await refreshUI();
});

(async () => {
  await loadDefaultConfig();
  await refreshUI();
  setInterval(() => void refreshUI(), 800);
})();
