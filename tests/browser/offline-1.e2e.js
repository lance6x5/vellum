/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// Injected by scripts/test-browser.mjs: wait until the service worker
// controls the page and has cached the app. The runner then stops the
// server and reloads (offline-2.e2e.js).
(async () => {
  const results = [];
  const check = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail: ok ? undefined : String(detail) });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, ms = 20000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const v = await fn();
      if (v) return v;
      await sleep(100);
    }
    return null;
  };
  const reg = await waitFor(() => navigator.serviceWorker.getRegistration());
  check("service worker registered", reg);
  check("registered at the app's folder", reg && reg.scope === new URL("./", location.href).href, reg?.scope);
  await navigator.serviceWorker.ready;
  check("service worker controls the page", await waitFor(() => navigator.serviceWorker.controller));
  const cached = await waitFor(async () => {
    const keys = await caches.keys();
    const shell = keys.find((k) => k.startsWith("vellum-shell-"));
    if (!shell) return null;
    const n = (await (await caches.open(shell)).keys()).length;
    return n >= 10 ? n : null;
  });
  check("app files are cached", cached, cached);
  return results;
})();
