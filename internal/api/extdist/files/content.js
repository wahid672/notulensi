// Observes active speaker names in Google Meet DOM and reports them to background.js
let timer = null;
let lastSpeaker = "";
let lastSentAt = 0;

function detectActiveSpeaker() {
  const tiles = Array.from(document.querySelectorAll("[data-participant-id]"));
  for (const tile of tiles) {
    const speakingIndicator = tile.querySelector(
      '[aria-label*="speaking" i], [jscontroller][style*="border"], .IisKdb, .tC2Wod, [data-is-speaking="true"]'
    );
    const audioBars = tile.querySelectorAll('[jsname="A3G6hb"] > div, [class*="speaking" i]');
    let looksActive = Boolean(speakingIndicator) || audioBars.length > 0;

    if (!looksActive) {
      const style = window.getComputedStyle(tile);
      if (style.boxShadow && style.boxShadow !== "none" && style.boxShadow.includes("rgb")) {
        looksActive = true;
      }
    }

    if (looksActive) {
      const nameEl = tile.querySelector("[data-self-name], [jscontroller] span, .zWGUib, .ZjFb7c");
      const name = (nameEl?.textContent || "").trim();
      if (name) {
        return name;
      }
    }
  }
  return "";
}

function startObserver() {
  if (timer) return;
  timer = setInterval(() => {
    const speaker = detectActiveSpeaker();
    if (!speaker) return;
    const now = Date.now();
    if (speaker !== lastSpeaker || now - lastSentAt > 2500) {
      lastSpeaker = speaker;
      lastSentAt = now;
      chrome.runtime.sendMessage({ type: "SPEAKER_EVENT", speaker }).catch(() => {});
    }
  }, 500);
}

startObserver();
