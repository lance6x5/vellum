/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { warpPerspective, sourcePointFor, rotatePixels } from "../../src/scan/warp.js";
import { outputSize, pdfPageSize, measureQuad, PAPER, MAX_LONG_SIDE } from "../../src/scan/page-size.js";
import { synthPage } from "./synthetic.js";

test("warp flattens a page in perspective into a clean rectangle", () => {
  const quad = [{ x: 40, y: 30 }, { x: 260, y: 50 }, { x: 280, y: 250 }, { x: 20, y: 230 }];
  const src = synthPage(300, 280, quad, { text: false, noise: 0, bg: 20, page: 230 });
  const out = warpPerspective(src, quad, 200, 260);
  assert.equal(out.width, 200);
  assert.equal(out.height, 260);
  // Every pixel away from the border is page, none is background.
  let dark = 0;
  for (let y = 3; y < 257; y++) for (let x = 3; x < 197; x++) if (out.data[(y * 200 + x) * 4] < 150) dark++;
  assert.equal(dark, 0);
  // And the background starts right outside: the corners land on the page corners.
  const outside = sourcePointFor(quad, 200, 260, { x: -4, y: -4 });
  assert.ok(outside.x < quad[0].x && outside.y < quad[0].y);
});

test("output pixel centers map to the right source points", () => {
  const quad = [{ x: 10, y: 10 }, { x: 110, y: 10 }, { x: 110, y: 60 }, { x: 10, y: 60 }];
  // An axis-aligned quad is a plain scale: (u, v) -> (10 + u/2, 10 + v/2).
  const p = sourcePointFor(quad, 200, 100, { x: 50, y: 40 });
  assert.ok(Math.abs(p.x - 35) < 1e-9 && Math.abs(p.y - 30) < 1e-9, JSON.stringify(p));
});

test("bilinear sampling interpolates between pixels", () => {
  // 2×1 image, black and white; upscale to 4×1: centers fall between them.
  const src = { width: 2, height: 1, data: new Uint8ClampedArray([0, 0, 0, 255, 200, 200, 200, 255]) };
  const out = warpPerspective(src, [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }, { x: 0, y: 1 }], 4, 1);
  const r = [0, 1, 2, 3].map((i) => out.data[i * 4]);
  assert.deepEqual(r, [0, 50, 150, 200]);
});

test("rotatePixels turns a 2×1 image clockwise", () => {
  const src = { width: 2, height: 1, data: new Uint8ClampedArray([1, 1, 1, 255, 2, 2, 2, 255]) };
  const turned1 = rotatePixels(src, 1);
  assert.equal(turned1.width, 1);
  assert.equal(turned1.height, 2);
  assert.deepEqual([turned1.data[0], turned1.data[4]], [1, 2]);
  const turned3 = rotatePixels(src, 3);
  assert.deepEqual([turned3.data[0], turned3.data[4]], [2, 1]);
  const turned2 = rotatePixels(src, 2);
  assert.deepEqual([turned2.data[0], turned2.data[4]], [2, 1]);
  assert.equal(rotatePixels(src, 4), src);
});

test("output size: auto keeps the measured proportions; paper sizes are exact", () => {
  const q = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 1500 }, { x: 0, y: 1500 }];
  assert.deepEqual(measureQuad(q), { width: 1000, height: 1500 });
  assert.deepEqual(outputSize(q, "auto"), { width: 1000, height: 1500 });
  const letter = outputSize(q, "letter");
  assert.ok(Math.abs(letter.width / letter.height - 8.5 / 11) < 0.002);
  const a4 = outputSize(q, "a4");
  assert.ok(Math.abs(a4.width / a4.height - 210 / 297) < 0.002);
  // A landscape quad gives a landscape page.
  const wide = outputSize([{ x: 0, y: 0 }, { x: 3000, y: 0 }, { x: 3000, y: 2000 }, { x: 0, y: 2000 }], "a4");
  assert.ok(wide.width > wide.height);
  // Capped for huge photos, at least the minimum for tiny ones.
  const huge = outputSize([{ x: 0, y: 0 }, { x: 5000, y: 0 }, { x: 5000, y: 7000 }, { x: 0, y: 7000 }], "auto");
  assert.equal(huge.height, MAX_LONG_SIDE);
  assert.equal(outputSize([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 200 }, { x: 0, y: 200 }], "auto").height, 1200);
  assert.equal(outputSize(q, "auto", 600).height, 600);
});

test("PDF page size follows the paper and the rotation", () => {
  assert.deepEqual(pdfPageSize("letter", 850, 1100), { width: 612, height: 792 });
  assert.deepEqual(pdfPageSize("letter", 1100, 850), { width: 792, height: 612 });
  assert.deepEqual(pdfPageSize("a4", 100, 141), { width: PAPER.a4.width, height: PAPER.a4.height });
  assert.deepEqual(pdfPageSize("auto", 500, 1000), { width: 396, height: 792 });
});
