/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Automatic page detection: find the four corners of the document in a
// photo. Pure (works on RGBA buffers), so Node can test it on synthetic
// images.
//
// 1. Downscale to at most 512 px on the long side, grayscale, and blur.
// 2. Make candidate regions three ways:
//    - bright: pixels above the Otsu threshold (a light page on a darker desk)
//    - dark:   pixels below it (a dark card on a light table)
//    - edges:  areas fully enclosed by Sobel edges (a page on a similar
//              background, as long as its outline shows)
// 3. For the largest connected regions, take the convex hull and reduce it
//    to the four vertices that keep the most area.
// 4. Score each quadrilateral by size and by how well four corners explain
//    its hull; reject ones that are tiny, bent, or are really the background.
import { convexHull, simplifyToQuad, polygonArea, isConvex, orderCorners } from "./geometry.js";

/** @typedef {import("./warp.js").Pixels} Pixels */
/** @typedef {import("./geometry.js").Point} Point */
/** @typedef {import("./geometry.js").Quad} Quad */
/** @typedef {{ quad: Quad, confidence: number, method: "bright" | "dark" | "edges" }} Detection */

const WORK_SIZE = 512;

/**
 * @param {Pixels} src
 * @returns {Detection | null} Corners in src pixels, or null if no page was found.
 */
export function detectQuad(src) {
  const factor = Math.max(1, Math.ceil(Math.max(src.width, src.height) / WORK_SIZE));
  const { gray, width, height } = downscaleGray(src, factor);
  const blurred = boxBlur(boxBlur(gray, width, height, 2), width, height, 2);

  /** @type {{ mask: Uint8Array, method: Detection["method"], grow: number, weight: number }[]} */
  const masks = [];
  const t = otsu(blurred);
  const bright = new Uint8Array(width * height);
  const dark = new Uint8Array(width * height);
  for (let i = 0; i < blurred.length; i++) {
    if (blurred[i] > t) bright[i] = 1;
    else dark[i] = 1;
  }
  masks.push({ mask: bright, method: "bright", grow: 0, weight: 1 });
  masks.push({ mask: dark, method: "dark", grow: 0, weight: 0.9 });
  const edges = edgeMask(blurred, width, height);
  masks.push({ mask: enclosed(edges, width, height), method: "edges", grow: 2, weight: 0.95 });

  /** @type {Detection | null} */
  let best = null;
  let bestScore = 0;
  const imageArea = width * height;
  for (const m of masks) {
    for (const region of largestRegions(m.mask, width, height, 3)) {
      const c = scoreRegion(region, width, height, imageArea, m.grow);
      if (!c) continue;
      const score = c.score * m.weight;
      if (score > bestScore) {
        bestScore = score;
        best = { quad: c.quad, confidence: c.confidence, method: m.method };
      }
    }
  }
  if (!best) return null;
  const quad = /** @type {Quad} */ (best.quad.map((p) => ({
    x: clamp(p.x * factor, 0, src.width),
    y: clamp(p.y * factor, 0, src.height),
  })));
  return { quad, confidence: best.confidence, method: best.method };
}

/** @param {number} v @param {number} lo @param {number} hi */
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Grayscale and box-average downscale by an integer factor.
 * @param {Pixels} src @param {number} factor
 */
export function downscaleGray(src, factor) {
  const width = Math.max(1, Math.floor(src.width / factor));
  const height = Math.max(1, Math.floor(src.height / factor));
  const gray = new Uint8Array(width * height);
  const d = src.data;
  const n = factor * factor;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let dy = 0; dy < factor; dy++) {
        let i = ((y * factor + dy) * src.width + x * factor) * 4;
        for (let dx = 0; dx < factor; dx++, i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      }
      gray[y * width + x] = Math.round(sum / n);
    }
  }
  return { gray, width, height };
}

/**
 * Separable box blur with edge clamping.
 * @param {Uint8Array} g @param {number} w @param {number} h @param {number} r
 */
export function boxBlur(g, w, h, r) {
  const tmp = new Uint8Array(g.length);
  const out = new Uint8Array(g.length);
  const size = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += g[y * w + clamp(k, 0, w - 1)];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = Math.round(sum / size);
      sum += g[y * w + clamp(x + r + 1, 0, w - 1)] - g[y * w + clamp(x - r, 0, w - 1)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += tmp[clamp(k, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = Math.round(sum / size);
      sum += tmp[clamp(y + r + 1, 0, h - 1) * w + x] - tmp[clamp(y - r, 0, h - 1) * w + x];
    }
  }
  return out;
}

/**
 * Otsu's threshold: the level that best separates the histogram in two.
 * @param {ArrayLike<number>} values 0..255
 */
export function otsu(values) {
  const hist = new Float64Array(256);
  for (let i = 0; i < values.length; i++) hist[values[i]]++;
  const total = values.length;
  let sumAll = 0;
  for (let v = 0; v < 256; v++) sumAll += v * hist[v];
  let wB = 0;
  let sumB = 0;
  let best = 0;
  let bestVar = -1;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > bestVar) {
      bestVar = between;
      best = t;
    }
  }
  return best;
}

/**
 * Sobel edges, thresholded (Otsu on the magnitude, at least 24) and
 * thickened by one pixel so outlines close up.
 * @param {Uint8Array} g @param {number} w @param {number} h
 */
function edgeMask(g, w, h) {
  const mag = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1];
      const gy = g[i + w - 1] + 2 * g[i + w] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - w] - g[i - w + 1];
      mag[i] = Math.min(255, Math.hypot(gx, gy) / 4);
    }
  }
  const t = Math.max(24, otsu(mag));
  const edge = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let on = 0;
      for (let dy = -1; dy <= 1 && !on; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < w && mag[yy * w + xx] > t) {
            on = 1;
            break;
          }
        }
      }
      edge[y * w + x] = on;
    }
  }
  return edge;
}

/**
 * Non-edge pixels that can't be reached from the image border without
 * crossing an edge: the insides of closed outlines.
 * @param {Uint8Array} edge @param {number} w @param {number} h
 */
function enclosed(edge, w, h) {
  const outside = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let sp = 0;
  /** @param {number} i */
  const seed = (i) => {
    if (!edge[i] && !outside[i]) {
      outside[i] = 1;
      stack[sp++] = i;
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  while (sp > 0) {
    const i = stack[--sp];
    const x = i % w;
    if (x > 0) seed(i - 1);
    if (x < w - 1) seed(i + 1);
    if (i >= w) seed(i - w);
    if (i < w * (h - 1)) seed(i + w);
  }
  const inside = new Uint8Array(w * h);
  for (let i = 0; i < inside.length; i++) inside[i] = !edge[i] && !outside[i] ? 1 : 0;
  return inside;
}

/**
 * @typedef {{ count: number, border: number, minX: Int32Array, maxX: Int32Array, minY: Int32Array, maxY: Int32Array }} Region
 * Row and column extremes (-1 where empty) are all the hull and the edge fit need.
 */

/**
 * The `k` largest 4-connected regions of a mask.
 * @param {Uint8Array} mask @param {number} w @param {number} h @param {number} k
 * @returns {Region[]}
 */
export function largestRegions(mask, w, h, k) {
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  /** @type {{ id: number, count: number, border: number }[]} */
  const stats = [];
  let next = 0;
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || label[start]) continue;
    const id = ++next;
    let sp = 0;
    let count = 0;
    let border = 0;
    label[start] = id;
    stack[sp++] = start;
    while (sp > 0) {
      const i = stack[--sp];
      count++;
      const x = i % w;
      const y = (i - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border++;
      if (x > 0 && mask[i - 1] && !label[i - 1]) { label[i - 1] = id; stack[sp++] = i - 1; }
      if (x < w - 1 && mask[i + 1] && !label[i + 1]) { label[i + 1] = id; stack[sp++] = i + 1; }
      if (y > 0 && mask[i - w] && !label[i - w]) { label[i - w] = id; stack[sp++] = i - w; }
      if (y < h - 1 && mask[i + w] && !label[i + w]) { label[i + w] = id; stack[sp++] = i + w; }
    }
    stats.push({ id, count, border });
  }
  const top = stats.sort((a, b) => b.count - a.count).slice(0, k);
  /** @type {Map<number, Region>} */
  const byId = new Map();
  for (const s of top) {
    byId.set(s.id, {
      count: s.count,
      border: s.border,
      minX: new Int32Array(h).fill(-1),
      maxX: new Int32Array(h).fill(-1),
      minY: new Int32Array(w).fill(-1),
      maxY: new Int32Array(w).fill(-1),
    });
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const r = byId.get(label[y * w + x]);
      if (!r) continue;
      if (r.minX[y] < 0) r.minX[y] = x;
      r.maxX[y] = x;
      if (r.minY[x] < 0) r.minY[x] = y;
      r.maxY[x] = y;
    }
  }
  return top.map((s) => /** @type {Region} */ (byId.get(s.id)));
}

/**
 * @param {Region} r @param {number} w @param {number} h @param {number} imageArea
 * @param {number} grow Pixels to push the outline outward (edge regions sit just inside the edge).
 */
function scoreRegion(r, w, h, imageArea, grow) {
  if (r.count < imageArea * 0.08) return null;
  // Mostly the image border: this is the background, not a page.
  if (r.border > 2 * (w + h) * 0.3) return null;
  /** @type {Point[]} */
  const pts = [];
  for (let y = 0; y < r.minX.length; y++) {
    if (r.minX[y] < 0) continue;
    pts.push({ x: r.minX[y], y }, { x: r.minX[y], y: y + 1 }, { x: r.maxX[y] + 1, y }, { x: r.maxX[y] + 1, y: y + 1 });
  }
  /** @type {Point[]} Points on the region's outline, at pixel edges. */
  const outline = [];
  for (let y = 0; y < r.minX.length; y++) {
    if (r.minX[y] >= 0) outline.push({ x: r.minX[y], y: y + 0.5 }, { x: r.maxX[y] + 1, y: y + 0.5 });
  }
  for (let x = 0; x < r.minY.length; x++) {
    if (r.minY[x] >= 0) outline.push({ x: x + 0.5, y: r.minY[x] }, { x: x + 0.5, y: r.maxY[x] + 1 });
  }
  const hull = convexHull(pts);
  if (hull.length < 4) return null;
  const hullArea = Math.abs(polygonArea(hull));
  let quad = refineCorners(orderCorners(simplifyToQuad(hull)), outline);
  if (grow) quad = growQuad(quad, grow);
  const area = Math.abs(polygonArea(quad));
  if (!isConvex(quad) || area < imageArea * 0.1) return null;
  if (!anglesOk(quad)) return null;
  const quadness = Math.min(1, area / hullArea); // 1 when four corners explain the outline
  const density = Math.min(1, r.count / hullArea); // low for thin rings or scattered regions
  if (quadness < 0.85 || density < 0.35) return null;
  const confidence = Math.min(1, Math.pow(quadness, 4) * Math.min(1, density / 0.6));
  return { quad, confidence, score: area * confidence };
}

/**
 * Sharpen the corners: fit a straight line to the outline points along the
 * middle of each side, then intersect neighboring lines. Blur rounds the
 * corners off, so the hull's vertices alone sit slightly inside them.
 * @param {Quad} q @param {Point[]} outline
 * @returns {Quad}
 */
export function refineCorners(q, outline) {
  /** @type {({ px: number, py: number, dx: number, dy: number } | null)[]} */
  const lines = [];
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 8) return q;
    const ux = (b.x - a.x) / L;
    const uy = (b.y - a.y) / L;
    const band = Math.max(2, 0.03 * L);
    let n = 0, sx = 0, sy = 0;
    /** @type {Point[]} */
    const near = [];
    for (const p of outline) {
      const t = (p.x - a.x) * ux + (p.y - a.y) * uy;
      const d = (p.x - a.x) * -uy + (p.y - a.y) * ux;
      if (t > 0.12 * L && t < 0.88 * L && Math.abs(d) <= band) {
        near.push(p);
        sx += p.x;
        sy += p.y;
        n++;
      }
    }
    if (n < 6) {
      lines.push(null);
      continue;
    }
    const mx = sx / n, my = sy / n;
    let cxx = 0, cxy = 0, cyy = 0;
    for (const p of near) {
      cxx += (p.x - mx) * (p.x - mx);
      cxy += (p.x - mx) * (p.y - my);
      cyy += (p.y - my) * (p.y - my);
    }
    // Principal direction of the points (total least squares).
    const theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
    let dx = Math.cos(theta), dy = Math.sin(theta);
    if (dx * ux + dy * uy < 0) { dx = -dx; dy = -dy; }
    lines.push({ px: mx, py: my, dx, dy });
  }
  const out = q.map((corner, i) => {
    const l1 = lines[(i + 3) % 4];
    const l2 = lines[i];
    if (!l1 || !l2) return corner;
    const den = l1.dx * l2.dy - l1.dy * l2.dx;
    if (Math.abs(den) < 0.2) return corner; // nearly parallel
    const t = ((l2.px - l1.px) * l2.dy - (l2.py - l1.py) * l2.dx) / den;
    const p = { x: l1.px + t * l1.dx, y: l1.py + t * l1.dy };
    const side = Math.min(dist2(corner, q[(i + 1) % 4]), dist2(corner, q[(i + 3) % 4]));
    // A big jump means the fit went wrong; keep the hull corner.
    return Math.hypot(p.x - corner.x, p.y - corner.y) > 0.15 * Math.sqrt(side) ? corner : p;
  });
  return /** @type {Quad} */ (out);
}

/** @param {Point} a @param {Point} b */
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

/** Every corner between 30° and 150°: a plausible page in perspective. @param {Point[]} q */
function anglesOk(q) {
  for (let i = 0; i < 4; i++) {
    const a = q[(i + 3) % 4];
    const b = q[i];
    const c = q[(i + 1) % 4];
    const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
    const cos = (v1x * v2x + v1y * v2y) / (Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y));
    const deg = (Math.acos(clamp(cos, -1, 1)) * 180) / Math.PI;
    if (deg < 30 || deg > 150) return false;
  }
  return true;
}

/**
 * Push each corner outward along its angle bisector so every edge moves
 * out by `d`.
 * @param {Quad} q @param {number} d
 * @returns {Quad}
 */
function growQuad(q, d) {
  return /** @type {Quad} */ (q.map((b, i) => {
    const a = q[(i + 3) % 4];
    const c = q[(i + 1) % 4];
    const u1 = norm(b.x - a.x, b.y - a.y);
    const u2 = norm(b.x - c.x, b.y - c.y);
    const bx = u1.x + u2.x;
    const by = u1.y + u2.y;
    const len = Math.hypot(bx, by) || 1;
    // Half the corner angle, from the two unit edge directions.
    const sinHalf = Math.sqrt(Math.max(1e-6, (1 - (u1.x * u2.x + u1.y * u2.y)) / 2));
    const k = d / sinHalf;
    return { x: b.x + (bx / len) * k, y: b.y + (by / len) * k };
  }));
}

/** @param {number} x @param {number} y */
function norm(x, y) {
  const l = Math.hypot(x, y) || 1;
  return { x: x / l, y: y / l };
}
