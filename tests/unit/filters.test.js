/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyEnhance, toneTable, adaptiveThreshold, luma } from "../../src/scan/filters.js";

/** A one-row RGBA buffer from RGB triples. */
const px = (...rgb) => ({
  width: rgb.length / 3,
  height: 1,
  data: new Uint8ClampedArray(rgb.flatMap((v, i) => (i % 3 === 2 ? [v, 255] : [v]))),
});

test("original with no adjustments is unchanged, and the input is never modified", () => {
  const src = px(10, 20, 30, 200, 100, 50);
  const before = Array.from(src.data);
  const out = applyEnhance(src, { filter: "original", brightness: 0, contrast: 0 });
  assert.deepEqual(Array.from(out.data), before);
  applyEnhance(src, { filter: "bw", brightness: 40, contrast: 40 });
  assert.deepEqual(Array.from(src.data), before);
});

test("grayscale uses luma for all three channels", () => {
  const out = applyEnhance(px(255, 0, 0, 0, 255, 0), { filter: "grayscale", brightness: 0, contrast: 0 });
  assert.deepEqual(Array.from(out.data), [76, 76, 76, 255, 150, 150, 150, 255]);
  assert.equal(luma(255, 255, 255), 255);
});

test("tone table: brightness shifts, contrast pivots on mid-gray, both clamp", () => {
  const flat = toneTable(0, 0);
  assert.equal(flat[0], 0);
  assert.equal(flat[200], 200);
  assert.equal(toneTable(50, 0)[100], 164);
  assert.equal(toneTable(100, 0)[200], 255);
  const c = toneTable(0, 50);
  assert.ok(c[100] < 100 && c[160] > 160, "more contrast spreads levels");
  assert.ok(Math.abs(c[128] - 128) <= 1, "mid-gray stays");
  const lo = toneTable(0, -100);
  assert.ok(Math.abs(lo[0] - 128) <= 1 && Math.abs(lo[255] - 128) <= 1, "no contrast is flat gray");
});

test("adaptive threshold keeps dark text under uneven light and clears the paper", () => {
  const w = 60;
  const h = 20;
  const gray = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const paper = 230 - x * 2; // light falls off from 230 to 112 across the page
      gray[y * w + x] = y >= 8 && y <= 10 ? paper * 0.4 : paper; // a text stroke
    }
  }
  const out = adaptiveThreshold(gray, w, h, { windowFraction: 0.5 });
  for (let x = 0; x < w; x++) {
    assert.equal(out[9 * w + x], 0, `ink at x=${x}`);
    assert.equal(out[2 * w + x], 255, `paper at x=${x}`);
    assert.equal(out[17 * w + x], 255, `paper at x=${x}`);
  }
});

test("clean black and white outputs only pure black and white", () => {
  const w = 16;
  const h = 16;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const v = (i * 37) % 256;
    data.set([v, v, v, 255], i * 4);
  }
  const out = applyEnhance({ width: w, height: h, data }, { filter: "bw", brightness: 0, contrast: 0 });
  for (let i = 0; i < out.data.length; i += 4) {
    assert.ok(out.data[i] === 0 || out.data[i] === 255);
    assert.equal(out.data[i], out.data[i + 2]);
  }
});
