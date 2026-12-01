/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// Browser tests without npm: launches the installed Chrome or Edge headless,
// drives it over the DevTools Protocol with Node's built-in WebSocket, and
// runs the suites in tests/browser/.
//   node scripts/test-browser.mjs
// Set CHROME_PATH to use a specific browser.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT, startServer } from "./serve.mjs";

// The project is served from /vellum/, as on GitHub Pages, so any URL that
// isn't relative shows up as a 404 here.
const BASE = "/vellum/";
const SUITES = [
  // App pages driven by an injected script that resolves to results.
  { name: "scan flow (upload, corners, enhance, pages, export)", url: "index.html?debug=1", script: "tests/browser/scan.e2e.js" },
  { name: "camera (fake camera)", url: "index.html?debug=1", script: "tests/browser/camera.e2e.js" },
  // At a phone-sized viewport.
  { name: "accessibility", url: "index.html?debug=1", script: "tests/browser/a11y.e2e.js", mobile: true },
  // Last, because it shuts the server down: cache everything, stop the
  // server, reload, and run again from the service worker alone.
  { name: "offline", url: "index.html?debug=1", script: "tests/browser/offline-1.e2e.js", offlineScript: "tests/browser/offline-2.e2e.js" },
];
const TIMEOUT_MS = 90_000;

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  const found = candidates.find((p) => fs.existsSync(/** @type {string} */ (p)));
  if (!found) throw new Error("No Chrome or Edge found. Set CHROME_PATH.");
  return /** @type {string} */ (found);
}

class Cdp {
  /** @param {string} wsUrl */
  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });
    return new Cdp(ws);
  }
  /** @param {WebSocket} ws */
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    /** @type {Map<number, { resolve: (v: any) => void, reject: (e: Error) => void }>} */
    this.pending = new Map();
    /** @type {((msg: any) => void)[]} */
    this.listeners = [];
    ws.addEventListener("message", (e) => {
      const msg = JSON.parse(String(e.data));
      if (msg.id && this.pending.has(msg.id)) {
        const p = /** @type {any} */ (this.pending.get(msg.id));
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message));
        else p.resolve(msg.result);
      } else {
        for (const l of this.listeners) l(msg);
      }
    });
  }
  /** @param {string} method @param {object} [params] @returns {Promise<any>} */
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  /** @param {string} expression */
  async evaluate(expression) {
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
  close() {
    this.ws.close();
  }
}

/** @param {number} ms */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const server = await startServer({ port: 0, base: BASE });
  const port = /** @type {import("node:net").AddressInfo} */ (server.address()).port;
  const origin = `http://127.0.0.1:${port}`;
  const base = origin + BASE;

  // A throwaway browser profile outside the project, removed afterwards.
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "vellum-test-"));
  const browserPath = findBrowser();
  const browser = spawn(
    browserPath,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-sync",
      "--disable-background-networking",
      "--disable-component-update",
      "--use-fake-ui-for-media-stream",
      // Two cameras, like a laptop webcam plus a camera on USB.
      "--use-fake-device-for-media-stream=device-count=2",
      "--window-size=1280,900",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );

  const wsUrl = await new Promise((resolve, reject) => {
    let buf = "";
    const timer = setTimeout(() => reject(new Error("Browser didn't start")), TIMEOUT_MS);
    browser.stderr.on("data", (d) => {
      buf += d;
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    browser.once("exit", (code) => reject(new Error(`Browser exited (${code})`)));
  });
  const debugPort = new URL(wsUrl).port;

  let failed = 0;
  let passed = 0;
  try {
    const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
    const page = targets.find((t) => t.type === "page");
    const cdp = await Cdp.connect(page.webSocketDebuggerUrl);
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    await cdp.send("Network.enable");
    /** @type {string[]} */
    const badRequests = [];
    cdp.listeners.push((msg) => {
      if (msg.method === "Network.requestWillBeSent") {
        const u = msg.params.request.url;
        if (!u.startsWith(base) && !/^(blob|data):/.test(u)) badRequests.push(`request outside the app: ${u}`);
      }
      if (msg.method === "Network.responseReceived" && msg.params.response.status >= 400) {
        badRequests.push(`${msg.params.response.status} ${msg.params.response.url}`);
      }
    });
    /** @type {string[]} */
    const consoleErrors = [];
    cdp.listeners.push((msg) => {
      if (msg.method === "Runtime.exceptionThrown") consoleErrors.push(msg.params.exceptionDetails.exception?.description ?? "exception");
      if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
        const text = msg.params.args.map((/** @type {any} */ a) => a.value ?? a.description).join(" ");
        consoleErrors.push(text);
      }
    });
    await cdp.send("Browser.grantPermissions", { origin, permissions: ["videoCapture"] }).catch(() => {});

    console.log(`Browser: ${browserPath}`);
    for (const suite of SUITES) {
      consoleErrors.length = 0;
      badRequests.length = 0;
      const url = base + suite.url;
      /** @type {{ name: string, ok: boolean, detail?: string }[]} */
      let results;
      try {
        if (suite.mobile) {
          await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
        } else {
          await cdp.send("Emulation.clearDeviceMetricsOverride");
        }
        await cdp.send("Page.navigate", { url });
        const deadline = Date.now() + TIMEOUT_MS;
        const loaded = `document.readyState === "complete" && location.href === ${JSON.stringify(url)}`;
        while (!(await cdp.evaluate(loaded).catch(() => false))) {
          if (Date.now() > deadline) throw new Error("page didn't load");
          await sleep(100);
        }
        if (suite.script) {
          const source = fs.readFileSync(path.join(ROOT, suite.script), "utf8");
          results = await cdp.evaluate(source);
          if (suite.offlineScript) {
            server.closeAllConnections();
            await new Promise((r) => server.close(r));
            const down = await fetch(base).then(() => false, () => true);
            results.push({ name: "the local server is stopped", ok: down });
            await cdp.send("Page.reload", { ignoreCache: true });
            await sleep(500);
            while (!(await cdp.evaluate(loaded).catch(() => false))) {
              if (Date.now() > deadline) throw new Error("page didn't load offline");
              await sleep(100);
            }
            results.push(...(await cdp.evaluate(fs.readFileSync(path.join(ROOT, suite.offlineScript), "utf8"))));
          }
        } else {
          while (!(results = await cdp.evaluate("window.__testResults"))) {
            if (Date.now() > deadline) throw new Error("timed out");
            await sleep(100);
          }
        }
      } catch (err) {
        results = [{ name: "suite ran to the end", ok: false, detail: err instanceof Error ? err.message : String(err) }];
      }
      console.log(`\n${suite.name}`);
      for (const r of results) {
        console.log(`  ${r.ok ? "ok  " : "FAIL"} ${r.name}${r.detail ? ` (${r.detail})` : ""}`);
        r.ok ? passed++ : failed++;
      }
      for (const e of consoleErrors) {
        console.log(`  FAIL console error: ${e}`);
        failed++;
      }
      // The offline suite stops the server on purpose, so failures are expected there.
      if (!suite.offlineScript) {
        for (const e of badRequests) {
          console.log(`  FAIL network: ${e}`);
          failed++;
        }
        if (!badRequests.length) {
          console.log("  ok   no failed requests, none outside the app");
          passed++;
        }
      }
    }
    cdp.close();
  } finally {
    const exited = new Promise((r) => browser.once("exit", r));
    browser.kill();
    server.close();
    await Promise.race([exited, sleep(5000)]);
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
