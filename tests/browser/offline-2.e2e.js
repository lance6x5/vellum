/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// Injected after the server has stopped: the app must load and work from
// the service worker's cache alone.
(async () => {
  const results = [];
  const check = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail: ok ? undefined : String(detail) });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const end = Date.now() + 15000;
  while (!window.__vellum && Date.now() < end) await sleep(100);
  check("app loads offline", window.__vellum);
  check("start page is shown", !document.getElementById("screen-start").hidden);
  check("version is shown", /^\d+\.\d+\.\d+$/.test(document.getElementById("app-version").textContent));
  const pdf = await import("./src/export/pdf.js").then(() => true, () => false);
  check("modules load from the cache", pdf);
  return results;
})();
