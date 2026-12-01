/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  orderCorners, homography, applyHomography, invert3, isConvex, polygonArea, convexHull, simplifyToQuad, defaultQuad,
} from "../../src/scan/geometry.js";

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test("orderCorners: any input order gives TL, TR, BR, BL", () => {
  const tl = { x: 10, y: 12 }, tr = { x: 200, y: 20 }, br = { x: 190, y: 300 }, bl = { x: 5, y: 280 };
  for (const perm of [[tl, tr, br, bl], [br, tl, bl, tr], [bl, br, tr, tl], [tr, bl, tl, br]]) {
    assert.deepEqual(orderCorners(perm), [tl, tr, br, bl]);
  }
});

test("orderCorners: a page rotated about 30 degrees", () => {
  const c = { x: 100, y: 100 };
  const a = Math.PI / 6;
  const rot = (x, y) => ({ x: c.x + x * Math.cos(a) - y * Math.sin(a), y: c.y + x * Math.sin(a) + y * Math.cos(a) });
  const tl = rot(-40, -60), tr = rot(40, -60), br = rot(40, 60), bl = rot(-40, 60);
  const q = orderCorners([br, bl, tr, tl]);
  assert.deepEqual(q, [tl, tr, br, bl]);
  assert.ok(polygonArea(q) > 0, "clockwise on screen");
  assert.ok(isConvex(q));
});

test("isConvex rejects a crossed (bow-tie) quad", () => {
  assert.equal(isConvex([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }]), false);
  assert.equal(isConvex(defaultQuad(100, 80)), true);
});

test("homography maps the four corners exactly and interior points projectively", () => {
  const src = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 140 }, { x: 0, y: 140 }];
  const dst = [{ x: 31, y: 17 }, { x: 420, y: 60 }, { x: 380, y: 590 }, { x: 12, y: 520 }];
  const H = homography(src, dst);
  for (let i = 0; i < 4; i++) {
    const p = applyHomography(H, src[i]);
    near(p.x, dst[i].x, 1e-7);
    near(p.y, dst[i].y, 1e-7);
  }
  // Straight lines stay straight: the center maps to where the diagonals cross.
  const c = applyHomography(H, { x: 50, y: 70 });
  const [p0, p1, p2, p3] = dst;
  // Intersection of p0-p2 and p1-p3.
  const d = (p2.x - p0.x) * (p3.y - p1.y) - (p2.y - p0.y) * (p3.x - p1.x);
  const t = ((p1.x - p0.x) * (p3.y - p1.y) - (p1.y - p0.y) * (p3.x - p1.x)) / d;
  near(c.x, p0.x + t * (p2.x - p0.x), 1e-7);
  near(c.y, p0.y + t * (p2.y - p0.y), 1e-7);
});

test("identity and inverse", () => {
  const sq = defaultQuad(10, 10, 0);
  const I = homography(sq, sq);
  [1, 0, 0, 0, 1, 0, 0, 0, 1].forEach((v, i) => near(I[i], v, 1e-9));
  const H = homography(sq, [{ x: 2, y: 1 }, { x: 13, y: 3 }, { x: 12, y: 15 }, { x: 0, y: 11 }]);
  const Hi = invert3(H);
  const p = { x: 3.3, y: 7.1 };
  const back = applyHomography(Hi, applyHomography(H, p));
  near(back.x, p.x, 1e-9);
  near(back.y, p.y, 1e-9);
});

test("homography refuses three corners in a line", () => {
  const sq = defaultQuad(10, 10, 0);
  assert.throws(() => homography(sq, [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }]));
});

test("convexHull and simplifyToQuad recover a quad from noisy outline points", () => {
  const q = [{ x: 20, y: 10 }, { x: 180, y: 30 }, { x: 170, y: 220 }, { x: 10, y: 200 }];
  const pts = [];
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    for (let t = 0; t <= 1; t += 0.05) pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  pts.push({ x: 100, y: 100 }, { x: 60, y: 120 }); // interior points
  const hull = convexHull(pts);
  assert.ok(hull.length >= 4);
  const got = orderCorners(simplifyToQuad(hull));
  got.forEach((p, i) => {
    near(p.x, q[i].x, 1e-6);
    near(p.y, q[i].y, 1e-6);
  });
});
