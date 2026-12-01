/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// Service worker: works offline after the first visit. Hand-written.
// - The app's own files are precached on install and served network-first,
//   so a running server (or GitHub Pages) always wins and the cache is the
//   offline fallback.
// - Only same-origin GET requests inside this app's folder are handled.
//   Scanned images are never cached: they live in memory and never reach
//   this worker.
// All paths are relative to the worker's scope, so the app works from any
// folder, e.g. https://<user>.github.io/vellum/.
/* eslint-env serviceworker */

// Bump when the app's files change.
const VERSION = "0.1.0";
const SHELL = `vellum-shell-${VERSION}`;

// PRECACHE-START (tests/unit/sw.test.js checks this matches the files on disk)
const PRECACHE = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "icons/icon.svg",
  "src/ui/styles.css",
  "src/app/main.js",
  "src/app/pages.js",
  "src/app/version.js",
  "src/export/pdf.js",
  "src/scan/detect.js",
  "src/scan/filters.js",
  "src/scan/geometry.js",
  "src/scan/page-size.js",
  "src/scan/warp.js",
  "src/ui/camera.js",
  "src/ui/corners.js",
  "src/ui/render.js",
];
// PRECACHE-END

const scopeUrl = new URL(self.registration.scope);
const shellUrls = new Set(PRECACHE.map((p) => new URL(p, scopeUrl).href));

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(PRECACHE.map((p) => new Request(new URL(p, scopeUrl), { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("vellum-") && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== scopeUrl.origin || !url.href.startsWith(scopeUrl.href)) return;
  const clean = new URL(url.pathname, url.origin).href; // ignore ?debug=1 etc.
  if (req.mode === "navigate" || shellUrls.has(clean)) {
    event.respondWith(networkFirst(req, req.mode === "navigate" ? scopeUrl.href : clean));
  }
});

/** @param {Request} req @param {string} key Cache key (without the query). */
async function networkFirst(req, key) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(key, res.clone());
    return res;
  } catch {
    const hit = (await cache.match(key)) ?? (await cache.match(new URL("index.html", scopeUrl).href));
    if (hit) return hit;
    throw new Error(`Offline and not cached: ${key}`);
  }
}
