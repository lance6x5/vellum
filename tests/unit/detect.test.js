/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { detectQuad, otsu } from "../../src/scan/detect.js";
import { synthPage } from "./synthetic.js";

/** Largest corner error in pixels. */
function maxError(got, want) {
  return Math.max(...want.map((p, i) => Math.hypot(got[i].x - p.x, got[i].y - p.y)));
}

test("otsu splits a two-level histogram between the levels", () => {
  const v = new Uint8Array(1000);
  v.fill(40, 0, 600);
  v.fill(210, 600);
  const t = otsu(v);
  assert.ok(t >= 40 && t < 210, String(t));
});

test("finds a tilted page in perspective on a dark desk", () => {
  const truth = [{ x: 92, y: 48 }, { x: 330, y: 70 }, { x: 352, y: 300 }, { x: 60, y: 280 }];
  const img = synthPage(420, 340, truth);
  const d = detectQuad(img);
  assert.ok(d, "detected");
  const err = maxError(d.quad, truth);
  assert.ok(err < 2, `corner error ${err.toFixed(2)} px`);
  assert.ok(d.confidence > 0.6, `confidence ${d.confidence}`);
});

test("works on a large photo (downscaled internally) and maps corners back", () => {
  const s = 4;
  const truth = [{ x: 120, y: 90 }, { x: 300, y: 60 }, { x: 330, y: 330 }, { x: 100, y: 300 }].map((p) => ({ x: p.x * s, y: p.y * s }));
  const img = synthPage(400 * s, 380 * s, truth, { text: false, noise: 2 });
  const d = detectQuad(img);
  assert.ok(d, "detected");
  const err = maxError(d.quad, truth);
  assert.ok(err < 1.5 * s, `corner error ${err.toFixed(2)} px at ${400 * s} px wide`);
});

test("finds a dark card on a light table", () => {
  const truth = [{ x: 80, y: 60 }, { x: 260, y: 75 }, { x: 250, y: 200 }, { x: 70, y: 190 }];
  const img = synthPage(320, 260, truth, { bg: 215, page: 70, text: false });
  const d = detectQuad(img);
  assert.ok(d, "detected");
  assert.ok(maxError(d.quad, truth) < 4, `error ${maxError(d.quad, truth)}`);
});

test("finds an outlined page on a similar background (edges)", () => {
  // Page only slightly brighter than the desk.
  const truth = [{ x: 50, y: 40 }, { x: 270, y: 50 }, { x: 260, y: 250 }, { x: 45, y: 240 }];
  const img = synthPage(320, 290, truth, { bg: 150, page: 190, text: false, noise: 3 });
  const d = detectQuad(img);
  assert.ok(d, "detected");
  assert.ok(maxError(d.quad, truth) < 4, `error ${maxError(d.quad, truth)} via ${d.method}`);
});

test("returns null for a blank image", () => {
  const img = synthPage(200, 150, [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], { bg: 128, page: 128, text: false, noise: 4 });
  assert.equal(detectQuad(img), null);
});
