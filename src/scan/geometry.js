/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Plane geometry for page corners: ordering, area, convexity, and the
// homography (projective transform) that maps one quadrilateral onto another.
// Pure, so Node can test it.

/** @typedef {{ x: number, y: number }} Point */
/** @typedef {[Point, Point, Point, Point]} Quad Top-left, top-right, bottom-right, bottom-left. */
/** @typedef {number[]} Matrix3 Row-major 3×3, nine numbers. */

/**
 * Put four points in page order: top-left, top-right, bottom-right,
 * bottom-left (clockwise on screen, where y grows downward). Works for
 * rotated pages: sorts by angle around the centroid, then starts from the
 * corner nearest the top-left.
 * @param {Point[]} pts Exactly four points, in any order.
 * @returns {Quad}
 */
export function orderCorners(pts) {
  if (pts.length !== 4) throw new Error("orderCorners needs 4 points");
  const cx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) / 4;
  const cy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) / 4;
  const sorted = pts
    .map((p) => ({ x: p.x, y: p.y, a: Math.atan2(p.y - cy, p.x - cx) }))
    .sort((p, q) => p.a - q.a); // clockwise on screen
  let start = 0;
  for (let i = 1; i < 4; i++) {
    if (sorted[i].x + sorted[i].y < sorted[start].x + sorted[start].y) start = i;
  }
  const out = /** @type {Quad} */ ([0, 1, 2, 3].map((k) => {
    const p = sorted[(start + k) % 4];
    return { x: p.x, y: p.y };
  }));
  return out;
}

/**
 * Signed area (shoelace). Positive for clockwise-on-screen order.
 * @param {Point[]} poly
 */
export function polygonArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/**
 * True if the quad is convex and not self-crossing (all turns the same way).
 * @param {Point[]} q
 */
export function isConvex(q) {
  let sign = 0;
  for (let i = 0; i < q.length; i++) {
    const a = q[i];
    const b = q[(i + 1) % q.length];
    const c = q[(i + 2) % q.length];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-9) return false;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

/** @param {Point} a @param {Point} b */
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Convex hull (Andrew's monotone chain), clockwise on screen.
 * @param {Point[]} points
 * @returns {Point[]}
 */
export function convexHull(points) {
  const p = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  /** @param {Point} o @param {Point} a @param {Point} b */
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  /** @type {Point[]} */
  const lower = [];
  for (const pt of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], pt) <= 0) lower.pop();
    lower.push(pt);
  }
  /** @type {Point[]} */
  const upper = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const pt = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], pt) <= 0) upper.pop();
    upper.push(pt);
  }
  upper.pop();
  lower.pop();
  // Counter-clockwise in math axes is clockwise on screen (y down).
  return lower.concat(upper);
}

/**
 * Reduce a convex polygon to four vertices, each time dropping the vertex
 * whose removal loses the least area. On a page outline the four survivors
 * are its corners.
 * @param {Point[]} hull Convex polygon with at least 4 vertices.
 * @returns {Point[]}
 */
export function simplifyToQuad(hull) {
  const poly = hull.slice();
  while (poly.length > 4) {
    let best = 0;
    let bestLoss = Infinity;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[(i - 1 + poly.length) % poly.length];
      const b = poly[i];
      const c = poly[(i + 1) % poly.length];
      const loss = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
      if (loss < bestLoss) {
        bestLoss = loss;
        best = i;
      }
    }
    poly.splice(best, 1);
  }
  return poly;
}

/**
 * Homography H with H·src[i] ∝ dst[i] for the four point pairs, solved as
 * an 8×8 linear system (h33 = 1) by Gaussian elimination.
 * @param {Point[]} src @param {Point[]} dst
 * @returns {Matrix3}
 */
export function homography(src, dst) {
  if (hasCollinear(src) || hasCollinear(dst)) throw new Error("Degenerate corners: three of them are in a line");
  /** @type {number[][]} */
  const A = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  const h = solve(A);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

/**
 * True if any three of the four points are (nearly) on one line.
 * @param {Point[]} q
 */
function hasCollinear(q) {
  const scale = Math.max(1e-12, ...q.map((p, i) => dist(p, q[(i + 2) % 4])));
  for (let i = 0; i < 4; i++) {
    const [a, b, c] = [q[i], q[(i + 1) % 4], q[(i + 2) % 4]];
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (Math.abs(cross) < 1e-9 * scale * scale) return true;
  }
  return false;
}

/**
 * Solve an n×(n+1) augmented system in place, with partial pivoting.
 * @param {number[][]} A
 * @returns {number[]}
 */
function solve(A) {
  const n = A.length;
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    if (Math.abs(A[piv][col]) < 1e-12) throw new Error("Degenerate corners: three of them are in a line");
    [A[col], A[piv]] = [A[piv], A[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = A[r][col] / A[col][col];
      if (f === 0) continue;
      for (let c = col; c <= n; c++) A[r][c] -= f * A[col][c];
    }
  }
  return A.map((row, i) => row[n] / row[i]);
}

/**
 * @param {Matrix3} H @param {Point} p
 * @returns {Point}
 */
export function applyHomography(H, p) {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  return { x: (H[0] * p.x + H[1] * p.y + H[2]) / w, y: (H[3] * p.x + H[4] * p.y + H[5]) / w };
}

/**
 * @param {Matrix3} m
 * @returns {Matrix3}
 */
export function invert3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-15) throw new Error("Matrix is not invertible");
  return [
    A / det, -(b * i - c * h) / det, (b * f - c * e) / det,
    B / det, (a * i - c * g) / det, -(a * f - c * d) / det,
    C / det, -(a * h - b * g) / det, (a * e - b * d) / det,
  ];
}

/**
 * Corners inset from the image edges: the fallback when no page is found.
 * @param {number} w @param {number} h @param {number} [inset] Fraction of each side.
 * @returns {Quad}
 */
export function defaultQuad(w, h, inset = 0.06) {
  const dx = w * inset;
  const dy = h * inset;
  return [
    { x: dx, y: dy },
    { x: w - dx, y: dy },
    { x: w - dx, y: h - dy },
    { x: dx, y: h - dy },
  ];
}

/**
 * @param {Point[]} q @param {number} s
 * @returns {Quad}
 */
export function scaleQuad(q, s) {
  return /** @type {Quad} */ (q.map((p) => ({ x: p.x * s, y: p.y * s })));
}
