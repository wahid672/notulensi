import { chromium } from "playwright";
import fs from "node:fs";
import readline from "node:readline";

function parseArgs() {
  const args = process.argv.slice(2);
  const out = {
    profileDir: `/tmp/meet-login-${Date.now()}`,
    timeoutMs: 300_000,
  };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--profile-dir" && args[i + 1]) out.profileDir = args[i + 1];
    if (args[i] === "--timeout-ms" && args[i + 1]) out.timeoutMs = Number(args[i + 1]);
  }
  return out;
}

function emit(payload) {
  process.stdout.write(JSON.stringify(payload) + "\n");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const cfg = parseArgs();
  fs.mkdirSync(cfg.profileDir, { recursive: true });

  let context;
  let stopping = false;

  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    try {
      if (context) await context.close();
    } catch {
      // ignore
    }
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());

  try {
    const launchOpts = {
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-blink-features=AutomationControlled",
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--window-size=1024,680",
        "--lang=en-US",
      ],
      viewport: { width: 1024, height: 680 },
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
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "webdriver", { get: () => undefined });
      Object.defineProperty(navigator, "languages", { get: () => ["en-US", "en", "id"] });
    });

    await page.goto(
      "https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmeet.google.com%2F",
      { waitUntil: "domcontentloaded", timeout: 45_000 }
    );

    let capturing = false;
    const pushFrame = async () => {
      if (stopping || capturing) return;
      capturing = true;
      try {
        const buf = await page.screenshot({ type: "jpeg", quality: 72 });
        emit({
          event: "frame",
          url: page.url(),
          image: buf.toString("base64"),
        });
      } catch {
        // page may be navigating
      } finally {
        capturing = false;
      }
    };

    const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
    rl.on("line", async (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let cmd;
      try {
        cmd = JSON.parse(trimmed);
      } catch {
        return;
      }
      try {
        if (cmd.type === "stop") {
          await shutdown();
          return;
        }
        if (cmd.type === "click" && typeof cmd.x === "number" && typeof cmd.y === "number") {
          await page.mouse.click(cmd.x, cmd.y);
          await sleep(180);
          await pushFrame();
        } else if (cmd.type === "type" && typeof cmd.text === "string") {
          await page.keyboard.type(cmd.text, { delay: 15 });
          await sleep(120);
          await pushFrame();
        } else if (cmd.type === "key" && typeof cmd.key === "string") {
          await page.keyboard.press(cmd.key);
          await sleep(180);
          await pushFrame();
        }
      } catch {
        // ignore transient input errors during navigation
      }
    });

    const deadline = Date.now() + cfg.timeoutMs;
    while (!stopping && Date.now() < deadline) {
      await pushFrame();

      // Check if user finished logging in and landed on meet.google.com with Google auth cookies
      const curUrl = page.url();
      if (curUrl.startsWith("https://meet.google.com")) {
        const cookies = await context.cookies("https://meet.google.com").catch(() => []);
        const hasAuthCookie = cookies.some(
          (c) =>
            c.name === "SID" ||
            c.name === "SAPISID" ||
            c.name === "__Secure-1PSID" ||
            c.name === "__Secure-3PSID"
        );
        if (hasAuthCookie) {
          const state = await context.storageState();
          emit({
            event: "logged_in",
            storage_state: JSON.stringify(state),
          });
          await sleep(300);
          await shutdown();
          return;
        }
      }

      await sleep(500);
    }

    emit({ event: "error", message: "Login session timed out after 5 minutes" });
    await shutdown();
  } catch (err) {
    emit({ event: "error", message: err?.message || String(err) });
    await shutdown();
  }
}

main();
