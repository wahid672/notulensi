let activeState = {
  recording: false,
  uploading: false,
  tabId: null,
  startedAt: 0,
  title: "",
  language: "",
  lastResult: null,
  lastError: "",
};

let speakerSpans = [];

async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
  });
  if (contexts.length > 0) return;
  await chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: ["USER_MEDIA"],
    justification: "Record meeting tab audio and upload to Notulensi server.",
  });
}

function recordSpeaker(speaker) {
  if (!activeState.recording || !speaker) return;
  const sec = (Date.now() - activeState.startedAt) / 1000;
  if (speakerSpans.length > 0) {
    const prev = speakerSpans[speakerSpans.length - 1];
    if (prev.speaker === speaker && sec - prev.end_sec < 3.5) {
      prev.end_sec = sec + 1.5;
      return;
    }
    if (prev.end_sec > sec) {
      prev.end_sec = sec;
    }
  }
  speakerSpans.push({
    speaker,
    start_sec: Math.round(sec * 100) / 100,
    end_sec: Math.round((sec + 2.0) * 100) / 100,
  });
}

async function stopAndUpload() {
  if (!activeState.recording) return;
  activeState.recording = false;
  activeState.uploading = true;
  await chrome.action.setBadgeText({ text: "UP" });
  await chrome.action.setBadgeBackgroundColor({ color: "#8b5cf6" });

  await chrome.runtime.sendMessage({
    target: "offscreen",
    type: "OFFSCREEN_STOP",
    speakerSpans,
  });
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (activeState.recording && activeState.tabId === tabId) {
    void stopAndUpload();
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "GET_STATE") {
    sendResponse(activeState);
    return false;
  }

  if (msg.type === "SPEAKER_EVENT") {
    if (sender.tab && sender.tab.id === activeState.tabId) {
      recordSpeaker(msg.speaker);
    }
    return false;
  }

  if (msg.type === "START_RECORDING") {
    (async () => {
      try {
        await ensureOffscreen();
        speakerSpans = [];
        activeState = {
          recording: true,
          uploading: false,
          tabId: msg.tabId,
          startedAt: Date.now(),
          title: msg.title,
          language: msg.language,
          lastResult: null,
          lastError: "",
        };

        await chrome.action.setBadgeText({ text: "REC" });
        await chrome.action.setBadgeBackgroundColor({ color: "#ef4444" });

        await chrome.runtime.sendMessage({
          target: "offscreen",
          type: "OFFSCREEN_START",
          streamId: msg.streamId,
          includeMic: msg.includeMic,
          serverUrl: msg.serverUrl,
          token: msg.token,
          title: msg.title,
          language: msg.language,
        });
        sendResponse({ ok: true, state: activeState });
      } catch (err) {
        activeState.recording = false;
        activeState.lastError = err?.message || String(err);
        await chrome.action.setBadgeText({ text: "" });
        sendResponse({ ok: false, error: activeState.lastError });
      }
    })();
    return true;
  }

  if (msg.type === "STOP_RECORDING") {
    (async () => {
      await stopAndUpload();
      sendResponse({ ok: true, state: activeState });
    })();
    return true;
  }

  if (msg.type === "UPLOAD_COMPLETE") {
    activeState.recording = false;
    activeState.uploading = false;
    activeState.lastResult = msg.meeting || null;
    activeState.lastError = msg.error || "";
    void chrome.action.setBadgeText({ text: "" });
    return false;
  }

  return false;
});
