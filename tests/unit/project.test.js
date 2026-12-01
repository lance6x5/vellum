/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// Project rules: the offline file list is complete, every URL is relative
// (the app runs from a sub-folder on GitHub Pages), nothing is fetched from
// elsewhere, and every first-party file carries the copyright header.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

/** @param {string} dir @returns {string[]} Relative paths with forward slashes. */
function walk(dir) {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((d) => {
    if (d.name.startsWith(".")) return [];
    const rel = dir ? `${dir}/${d.name}` : d.name;
    return d.isDirectory() ? walk(rel) : [rel];
  });
}

test("the service worker precaches exactly the app's files", () => {
  const sw = read("sw.js");
  const block = sw.slice(sw.indexOf("PRECACHE-START"), sw.indexOf("PRECACHE-END"));
  const listed = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((p) => p !== "./");
  const expected = ["index.html", "manifest.webmanifest", ...walk("src"), ...walk("icons")].sort();
  assert.deepEqual([...listed].sort(), expected);
  for (const p of listed) assert.ok(fs.existsSync(path.join(ROOT, p)), p);
  const pkg = JSON.parse(read("package.json"));
  assert.match(sw, new RegExp(`const VERSION = "${pkg.version.replace(/\./g, "\\.")}"`));
});

test("every URL in the app is relative, and nothing comes from another origin", () => {
  const files = ["index.html", "manifest.webmanifest", "sw.js", ...walk("src")];
  for (const f of files) {
    const s = read(f);
    // src/href attributes, url(), import specifiers, register() and fetch-like calls.
    const refs = [
      ...s.matchAll(/\b(?:src|href)="([^"]*)"/g),
      ...s.matchAll(/url\(\s*["']?([^"')]+)/g),
      ...s.matchAll(/\bfrom\s+"([^"]+)"/g),
      ...s.matchAll(/\bimport\(\s*"([^"]+)"/g),
      ...s.matchAll(/register\(\s*"([^"]+)"/g),
      ...s.matchAll(/"(?:start_url|scope|src)"\s*:\s*"([^"]*)"/g),
    ].map((m) => m[1]);
    for (const r of refs) {
      assert.ok(!r.startsWith("/"), `${f}: root-relative URL ${r}`);
      assert.ok(!/^[a-z][a-z0-9+.-]*:\/\//i.test(r), `${f}: absolute URL ${r}`);
    }
  }
  const m = JSON.parse(read("manifest.webmanifest"));
  assert.equal(m.start_url, "./");
  assert.equal(m.scope, "./");
  assert.match(read("index.html"), /Content-Security-Policy" content="default-src 'self';[^"]*connect-src 'self';/);
  assert.ok(fs.existsSync(path.join(ROOT, ".nojekyll")), ".nojekyll for GitHub Pages");
});

test("every first-party source file starts with the copyright header", () => {
  const files = [...walk("src"), ...walk("scripts"), ...walk("tests"), "sw.js", "index.html", "start.cmd", "start.command", "icons/icon.svg"];
  for (const f of files) {
    const head = read(f).split(/\r?\n/).slice(0, 3).join("\n");
    assert.match(head, /Vellum · © 2026 Silverlight DevTech\. All rights reserved\./, f);
  }
});
