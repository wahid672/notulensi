let recorder = null;
let recordedChunks = [];
let audioCtx = null;
let activeStreams = [];
let uploadCfg = null;

function stopStreams() {
  for (const s of activeStreams) {
    for (const t of s.getTracks()) {
      t.stop();
    }
  }
  activeStreams = [];
  if (audioCtx) {
    audioCtx.close().catch(() => {});
    audioCtx = null;
  }
}

async function startCapture(msg) {
  uploadCfg = {
    serverUrl: msg.serverUrl,
    token: msg.token,
    title: msg.title,
    language: msg.language,
  };
  recordedChunks = [];

  const tabStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: msg.streamId,
      },
    },
    video: false,
  });
  activeStreams.push(tabStream);

  audioCtx = new AudioContext();
  const dest = audioCtx.createMediaStreamDestination();

  // Route tab audio both to speakers (so user still hears meeting) and to recorder mix
  const tabSource = audioCtx.createMediaStreamSource(tabStream);
  tabSource.connect(audioCtx.destination);
  tabSource.connect(dest);

  // Optionally mix user's microphone into recorder ONLY (never to speakers to avoid echo)
  if (msg.includeMic) {
    try {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      });
      activeStreams.push(micStream);
      const micSource = audioCtx.createMediaStreamSource(micStream);
      micSource.connect(dest);
    } catch {
      // Mic permission not granted; continue recording tab audio cleanly
    }
  }

  const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
    ? "audio/webm;codecs=opus"
    : "audio/webm";

  recorder = new MediaRecorder(dest.stream, {
    mimeType,
    audioBitsPerSecond: 32000,
  });

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      recordedChunks.push(ev.data);
    }
  };

  recorder.start(1000);
}

async function finishAndUpload(speakerSpans) {
  try {
    if (recorder && recorder.state !== "inactive") {
      await new Promise((resolve) => {
        recorder.onstop = resolve;
        recorder.stop();
      });
    }
    stopStreams();

    const blob = new Blob(recordedChunks, { type: "audio/webm" });
    recordedChunks = [];

    if (blob.size < 512) {
      throw new Error("Recorded audio was empty.");
    }

    const form = new FormData();
    form.append("file", blob, `meeting-${Date.now()}.webm`);
    if (uploadCfg.title) form.append("title", uploadCfg.title);
    if (uploadCfg.language) form.append("language", uploadCfg.language);
    if (Array.isArray(speakerSpans) && speakerSpans.length > 0) {
      form.append("speaker_spans", JSON.stringify(speakerSpans));
    }

    const res = await fetch(`${uploadCfg.serverUrl}/api/meetings/upload`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${uploadCfg.token}`,
      },
      body: form,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Upload failed (${res.status})`);
    }

    chrome.runtime.sendMessage({ type: "UPLOAD_COMPLETE", meeting: data });
  } catch (err) {
    stopStreams();
    chrome.runtime.sendMessage({
      type: "UPLOAD_COMPLETE",
      error: err?.message || String(err),
    });
  } finally {
    recorder = null;
  }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.target !== "offscreen") return false;
  if (msg.type === "OFFSCREEN_START") {
    void startCapture(msg).catch((err) => {
      stopStreams();
      chrome.runtime.sendMessage({
        type: "UPLOAD_COMPLETE",
        error: err?.message || String(err),
      });
    });
  } else if (msg.type === "OFFSCREEN_STOP") {
    void finishAndUpload(msg.speakerSpans || []);
  }
  return false;
});
