/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { makePage, movePage, rotate, exportName } from "../../src/app/pages.js";
import { defaultQuad } from "../../src/scan/geometry.js";
import { VERSION } from "../../src/app/version.js";

test("makePage gives unique ids and sensible defaults, keeping chosen defaults", () => {
  const a = makePage("img", 100, 80, defaultQuad(100, 80), true);
  const b = makePage("img", 100, 80, defaultQuad(100, 80), false, { size: "a4", filter: "bw" });
  assert.notEqual(a.id, b.id);
  assert.equal(a.size, "auto");
  assert.equal(a.filter, "original");
  assert.equal(b.size, "a4");
  assert.equal(b.filter, "bw");
  assert.equal(a.rotation, 0);
});

test("movePage reorders and clamps at the ends", () => {
  assert.deepEqual(movePage(["a", "b", "c"], 0, 1), ["b", "a", "c"]);
  assert.deepEqual(movePage(["a", "b", "c"], 2, -1), ["a", "c", "b"]);
  assert.deepEqual(movePage(["a", "b", "c"], 0, -1), ["a", "b", "c"]);
  assert.deepEqual(movePage(["a", "b", "c"], 2, 5), ["a", "b", "c"]);
});

test("rotate wraps in both directions", () => {
  assert.equal(rotate(3, 1), 0);
  assert.equal(rotate(0, -1), 3);
  assert.equal(rotate(1, 2), 3);
});

test("export names are dated and numbered", () => {
  const d = new Date(2026, 10, 30);
  assert.equal(exportName(d, "pdf"), "scan-2026-11-30.pdf");
  assert.equal(exportName(d, "jpg"), "scan-2026-11-30.jpg");
  assert.equal(exportName(d, "jpg", 2, 12), "scan-2026-11-30-p03.jpg");
  assert.equal(exportName(d, "jpg", 99, 120), "scan-2026-11-30-p100.jpg");
});

test("the app version matches package.json and the top CHANGELOG entry", () => {
  const pkg = JSON.parse(fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  assert.equal(VERSION, pkg.version);
  const log = fs.readFileSync(new URL("../../CHANGELOG.md", import.meta.url), "utf8");
  assert.equal(log.match(/^## (\d+\.\d+\.\d+) — \d{4}-\d{2}-\d{2}$/m)?.[1], pkg.version);
});
