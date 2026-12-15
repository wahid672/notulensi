import { chromium } from "playwright";
import fs from "node:fs";
import readline from "node:readline";

function parseArgs() {
  const args = process.argv.slice(2);
  const out = {
    url: process.env.MEET_URL || "",
    name: process.env.BOT_NAME || "Notulensi Bot",
    profileDir: process.env.BOT_PROFILE_DIR || `/tmp/meet-profiles/default-${Date.now()}`,
    cookiesFile: process.env.BOT_COOKIES_FILE || "",
    joinTimeoutMs: Number(process.env.BOT_JOIN_TIMEOUT_MS || 300_000),
    maxDurationMs: Number(process.env.BOT_MAX_DURATION_MS || 10_800_000),
    lonelyTimeoutMs: Number(process.env.BOT_LONELY_TIMEOUT_MS || 60_000),
  };
  for (let i = 0; i < args.length; i++) {
    const k = args[i];
    const v = args[i + 1];
    if (k === "--url" && v) out.url = v;
    if (k === "--name" && v) out.name = v;
    if (k === "--profile-dir" && v) out.profileDir = v;
    if (k === "--cookies-file" && v) out.cookiesFile = v;
    if (k === "--join-timeout-ms" && v) out.joinTimeoutMs = Number(v);
    if (k === "--max-duration-ms" && v) out.maxDurationMs = Number(v);
    if (k === "--lonely-timeout-ms" && v) out.lonelyTimeoutMs = Number(v);
  }
  return out;
}

function emit(payload) {
  process.stdout.write(JSON.stringify({ ts_ms: Date.now(), ...payload }) + "\n");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function clickFirstMatching(page, selectors, timeout = 1500) {
  for (const sel of selectors) {
    try {
      const loc = page.locator(sel).first();
      if (await loc.isVisible({ timeout })) {
        await loc.click({ timeout: 3000 });
        return true;
      }
    } catch {
      // try next selector
    }
  }
  return false;
}

async function main() {
  const cfg = parseArgs();
  if (!cfg.url) {
    emit({ event: "error", message: "missing --url" });
    process.exit(1);
  }

  fs.mkdirSync(cfg.profileDir, { recursive: true });
  emit({ event: "launching" });

  let context;
  let stopping = false;

  const shutdown = async (reason) => {
    if (stopping) return;
    stopping = true;
    emit({ event: "ending", reason });
    try {
      if (context) {
        const page = context.pages()[0];
        if (page) {
          await clickFirstMatching(
            page,
            [
              'button[aria-label*="Leave call" i]',
              'button[aria-label*="Keluar dari panggilan" i]',
              'button[aria-label*="Keluar" i]',
            ],
            800
          );
          await sleep(400);
        }
        await context.close();
      }
    } catch {
      // ignore close errors
    } finally {
      emit({ event: "ended", reason });
      process.exit(0);
    }
  };

  process.on("SIGINT", () => void shutdown("sigint"));
  process.on("SIGTERM", () => void shutdown("sigterm"));

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", (line) => {
    if (line.trim().toLowerCase() === "stop") {
      void shutdown("requested_stop");
    }
  });

  try {
    const launchOpts = {
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-blink-features=AutomationControlled",
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        "--autoplay-policy=no-user-gesture-required",
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--window-size=1280,720",
        "--lang=en-US",
      ],
      viewport: { width: 1280, height: 720 },
      permissions: ["microphone", "camera"],
    };
    try {
      context = await chromium.launchPersistentContext(cfg.profileDir, {
        ...launchOpts,
        channel: "chromium",
      });
    } catch {
      context = await chromium.launchPersistentContext(cfg.profileDir, launchOpts);
    }

    const page = context.pages()[0] || (await context.newPage());

    if (cfg.cookiesFile && fs.existsSync(cfg.cookiesFile)) {
      try {
        const raw = JSON.parse(fs.readFileSync(cfg.cookiesFile, "utf8"));
        const rawCookies = Array.isArray(raw) ? raw : Array.isArray(raw?.cookies) ? raw.cookies : [];
        const normalized = rawCookies
          .filter((c) => c && c.name && c.value !== undefined && c.domain)
          .map((c) => {
            const ss = String(c.sameSite || "").toLowerCase();
            let sameSite = "Lax";
            if (ss === "none" || ss === "no_restriction") sameSite = "None";
            else if (ss === "strict") sameSite = "Strict";
            const outCookie = {
              name: String(c.name),
              value: String(c.value),
              domain: String(c.domain),
              path: String(c.path || "/"),
              httpOnly: Boolean(c.httpOnly),
              secure: Boolean(c.secure || sameSite === "None"),
              sameSite,
            };
            const exp = Number(c.expirationDate ?? c.expires);
            if (Number.isFinite(exp) && exp > 0) {
              outCookie.expires = exp;
            }
            return outCookie;
          });
        if (normalized.length > 0) {
          let loaded = 0;
          for (const cookie of normalized) {
            try {
              if (cookie.name.startsWith("__Host-")) {
                const host = cookie.domain.replace(/^\./, "");
                await context.addCookies([
                  {
                    name: cookie.name,
                    value: cookie.value,
                    url: `https://${host}/`,
                    httpOnly: cookie.httpOnly,
                    secure: true,
                    sameSite: cookie.sameSite,
                    ...(cookie.expires ? { expires: cookie.expires } : {}),
                  },
                ]);
              } else {
                await context.addCookies([cookie]);
              }
              loaded++;
            } catch {
              // skip individual incompatible cookie without failing the batch
            }
          }
          console.error(`[meet-bot] loaded ${loaded}/${normalized.length} cookies`);
        }
      } catch (cookieErr) {
        console.error("[meet-bot] failed to load cookies:", cookieErr?.message || cookieErr);
      }
    }

    await page.addInitScript(() => {
      Object.defineProperty(navigator, "webdriver", { get: () => undefined });
      Object.defineProperty(navigator, "languages", { get: () => ["en-US", "en", "id"] });
    });

    await page.goto(cfg.url, { waitUntil: "domcontentloaded", timeout: 45_000 });

    const preJoinDeadline = Date.now() + 45_000;
    let micMuted = false;
    let camMuted = false;
    let guestClicked = false;
    let nameFilled = false;
    let clickedJoin = false;
    let alreadyInCall = false;

    const joinSelectors = [
      'button:has-text("Ask to join")',
      'div[role="button"]:has-text("Ask to join")',
      'span:has-text("Ask to join")',
      'button:has-text("Join now")',
      'div[role="button"]:has-text("Join now")',
      'span:has-text("Join now")',
      'button:has-text("Minta bergabung")',
      'span:has-text("Minta bergabung")',
      'button:has-text("Gabung sekarang")',
      'span:has-text("Gabung sekarang")',
    ];

    const nameSelectors = [
      'input[placeholder*="Your name" i]',
      'input[aria-label*="Your name" i]',
      'input[placeholder*="Nama Anda" i]',
      'input[aria-label*="Nama Anda" i]',
      'input[placeholder*="name" i]',
      'input[type="text"]',
    ];

    while (!stopping && Date.now() < preJoinDeadline) {
      const curUrl = page.url();
      if (curUrl.includes("accounts.google.com")) {
        emit({
          event: "error",
          message:
            "Google Meet redirected to sign-in. Set Host Controls -> Meeting Access to 'Open' so guests can join.",
        });
        await shutdown("signin_required");
        return;
      }

      // Check if already admitted directly
      const inCallNow = await page.evaluate(() =>
        Boolean(
          document.querySelector(
            'button[aria-label*="Leave call" i], button[aria-label*="Keluar dari panggilan" i], button[aria-label*="Keluar" i]'
          )
        )
      );
      if (inCallNow) {
        alreadyInCall = true;
        clickedJoin = true;
        break;
      }

      // Dismiss popups if present
      await clickFirstMatching(
        page,
        [
          'button:has-text("Got it")',
          'button:has-text("Mengerti")',
          'button:has-text("Dismiss")',
          'button:has-text("Continue without")',
          'button:has-text("Lanjutkan tanpa")',
        ],
        300
      );

      if (!micMuted) {
        micMuted = await clickFirstMatching(
          page,
          [
            'div[role="button"][aria-label*="Turn off microphone" i]',
            'button[aria-label*="Turn off microphone" i]',
            'div[role="button"][aria-label*="Nonaktifkan mikrofon" i]',
            'button[aria-label*="Nonaktifkan mikrofon" i]',
          ],
          300
        );
      }

      if (!camMuted) {
        camMuted = await clickFirstMatching(
          page,
          [
            'div[role="button"][aria-label*="Turn off camera" i]',
            'button[aria-label*="Turn off camera" i]',
            'div[role="button"][aria-label*="Nonaktifkan kamera" i]',
            'button[aria-label*="Nonaktifkan kamera" i]',
          ],
          300
        );
      }

      if (!guestClicked) {
        guestClicked = await clickFirstMatching(
          page,
          [
            'button:has-text("Continue as guest")',
            'div[role="button"]:has-text("Continue as guest")',
            'span:has-text("Continue as guest")',
            'button:has-text("Lanjutkan sebagai tamu")',
            'div[role="button"]:has-text("Lanjutkan sebagai tamu")',
            'span:has-text("Lanjutkan sebagai tamu")',
          ],
          400
        );
        if (guestClicked) {
          await sleep(1000);
          continue;
        }
      }

      if (!nameFilled) {
        for (const sel of nameSelectors) {
          try {
            const input = page.locator(sel).first();
            if (await input.isVisible({ timeout: 250 })) {
              await input.fill(cfg.name);
              nameFilled = true;
              await sleep(400);
              break;
            }
          } catch {
            // continue
          }
        }
      }

      // Check explicit block/error messages from Meet (do not false-positive when "Continue as guest" is shown)
      const pageState = await page.evaluate(() => {
        const txt = (document.body?.innerText || "").trim();
        const lower = txt.toLowerCase();
        return {
          snippet: txt.replace(/\s+/g, " ").slice(0, 260),
          blocked:
            lower.includes("you can't join this video call") ||
            lower.includes("anda tidak dapat bergabung") ||
            lower.includes("this meeting is full") ||
            lower.includes("check your meeting code"),
        };
      });

      if (pageState.blocked) {
        emit({
          event: "error",
          message: `Google Meet blocked guest join: ${pageState.snippet}`,
        });
        await shutdown("guest_blocked");
        return;
      }

      // Try clicking Join / Ask to join once visible and enabled
      for (const sel of joinSelectors) {
        try {
          const loc = page.locator(sel).first();
          if (await loc.isVisible({ timeout: 250 })) {
            const disabled = await loc.getAttribute("aria-disabled").catch(() => null);
            if (disabled === "true") continue;
            await loc.click({ timeout: 2000 });
            clickedJoin = true;
            break;
          }
        } catch {
          // try next selector
        }
      }
      if (clickedJoin) break;

      await sleep(700);
    }

    if (!clickedJoin) {
      const diag = await page
        .evaluate(() => (document.body?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 260))
        .catch(() => "");
      const msg = `Could not find Join / Ask to join button (url=${page.url()}, text="${diag}")`;
      console.error("[meet-bot]", msg);
      emit({ event: "error", message: msg });
      await shutdown("join_button_not_found");
      return;
    }

    if (!alreadyInCall) {
      emit({ event: "waiting_room" });
    }

    // Wait until Leave Call button is visible (meaning bot is admitted into the call)
    const joinDeadline = Date.now() + cfg.joinTimeoutMs;
    let joined = false;

    while (!stopping && Date.now() < joinDeadline) {
      const inCall = await page.evaluate(() => {
        const leaveBtn = document.querySelector(
          'button[aria-label*="Leave call" i], button[aria-label*="Keluar dari panggilan" i], button[aria-label*="Keluar" i]'
        );
        return Boolean(leaveBtn);
      });
      if (inCall) {
        joined = true;
        break;
      }

      const denied = await page.evaluate(() => {
        const txt = (document.body?.innerText || "").trim();
        const lower = txt.toLowerCase();
        const matched =
          lower.includes("you can't join this video call") ||
          lower.includes("denied your request") ||
          lower.includes("anda tidak dapat bergabung") ||
          lower.includes("no one responded");
        return {
          matched,
          snippet: txt.replace(/\s+/g, " ").slice(0, 260),
        };
      });
      if (denied.matched) {
        const msg = `Entry denied or ended (${denied.snippet})`;
        console.error("[meet-bot]", msg);
        emit({ event: "error", message: msg });
        await shutdown("entry_denied");
        return;
      }

      await sleep(1000);
    }

    if (!joined) {
      emit({ event: "error", message: "Timed out waiting in Google Meet lobby" });
      await shutdown("join_timeout");
      return;
    }

    emit({ event: "joined" });

    // Observe active speakers & meeting end state
    const callDeadline = Date.now() + cfg.maxDurationMs;
    let lonelySince = null;
    let lastSpeaker = "";
    let lastSpeakerEmitAt = 0;

    while (!stopping && Date.now() < callDeadline) {
      const state = await page.evaluate((botName) => {
        const txt = (document.body?.innerText || "").toLowerCase();
        const ended =
          txt.includes("you've been removed") ||
          txt.includes("the call ended") ||
          txt.includes("return to home screen") ||
          txt.includes("anda telah dikeluarkan") ||
          txt.includes("panggilan berakhir");

        const leaveBtn = document.querySelector(
          'button[aria-label*="Leave call" i], button[aria-label*="Keluar dari panggilan" i], button[aria-label*="Keluar" i]'
        );

        // Participant count estimation from tiles or People badge
        const tiles = Array.from(document.querySelectorAll("[data-participant-id]"));
        let participantCount = tiles.length;
        if (participantCount === 0) {
          const peopleBtn = document.querySelector(
            'button[aria-label*="Show everyone" i], button[aria-label*="Tampilkan semua orang" i]'
          );
          if (peopleBtn) {
            const match = (peopleBtn.textContent || "").match(/\d+/);
            if (match) participantCount = parseInt(match[0], 10);
          }
        }

        // Active speaker heuristic across Meet DOM tiles & speaking indicators
        let activeSpeaker = "";
        for (const tile of tiles) {
          // Google Meet renders speaking waves/rings or elevated border classes on active speaking tile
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
            const candidate = (nameEl?.textContent || "").trim();
            if (
              candidate &&
              candidate.toLowerCase() !== botName.toLowerCase() &&
              candidate.toLowerCase() !== "you" &&
              candidate.toLowerCase() !== "anda"
            ) {
              activeSpeaker = candidate;
              break;
            }
          }
        }

        return {
          ended: ended || !leaveBtn,
          participantCount,
          activeSpeaker,
        };
      }, cfg.name);

      if (state.ended) {
        await shutdown("call_ended");
        return;
      }

      if (state.activeSpeaker) {
        const now = Date.now();
        if (state.activeSpeaker !== lastSpeaker || now - lastSpeakerEmitAt > 2500) {
          lastSpeaker = state.activeSpeaker;
          lastSpeakerEmitAt = now;
          emit({ event: "speaker", name: state.activeSpeaker });
        }
      }

      if (state.participantCount > 0 && state.participantCount <= 1) {
        if (!lonelySince) lonelySince = Date.now();
        if (Date.now() - lonelySince >= cfg.lonelyTimeoutMs) {
          await shutdown("lonely_room");
          return;
        }
      } else {
        lonelySince = null;
      }

      await sleep(500);
    }

    await shutdown("max_duration_reached");
  } catch (err) {
    emit({ event: "error", message: err?.message || String(err) });
    await shutdown("exception");
  }
}

main();
