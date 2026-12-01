/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// The list of scanned pages and the edits on each. Plain data and pure list
// operations, so Node can test them. Images stay in memory only.

/** @typedef {import("../scan/geometry.js").Quad} Quad */
/** @typedef {import("../scan/page-size.js").PageSizeId} PageSizeId */
/** @typedef {import("../scan/filters.js").FilterId} FilterId */

/**
 * @template [S=unknown]
 * @typedef {object} Page
 * @property {number} id
 * @property {S} source The original image (an ImageBitmap in the browser).
 * @property {number} sourceWidth @property {number} sourceHeight
 * @property {Quad} corners Page corners in source pixels.
 * @property {boolean} detected True if the corners came from page detection.
 * @property {PageSizeId} size
 * @property {FilterId} filter
 * @property {number} brightness -100..100
 * @property {number} contrast -100..100
 * @property {number} rotation Quarter turns clockwise, 0..3.
 */

let nextId = 1;

/**
 * @template S
 * @param {S} source @param {number} w @param {number} h @param {Quad} corners @param {boolean} detected
 * @param {Partial<Page<S>>} [defaults] e.g. the size and filter last chosen.
 * @returns {Page<S>}
 */
export function makePage(source, w, h, corners, detected, defaults = {}) {
  return {
    size: "auto",
    filter: "original",
    brightness: 0,
    contrast: 0,
    rotation: 0,
    ...defaults,
    id: nextId++,
    source,
    sourceWidth: w,
    sourceHeight: h,
    corners,
    detected,
  };
}

/**
 * Move the page at `from` by `delta` places, clamped to the list.
 * @template T @param {T[]} list @param {number} from @param {number} delta
 * @returns {T[]} A new array.
 */
export function movePage(list, from, delta) {
  const to = Math.max(0, Math.min(list.length - 1, from + delta));
  const out = list.slice();
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}

/** @param {number} rotation @param {number} turns */
export const rotate = (rotation, turns) => (((rotation + turns) % 4) + 4) % 4;

/**
 * File names for exports, dated: scan-2026-11-30.pdf, scan-2026-11-30-p01.jpg.
 * @param {Date} d @param {"pdf" | "jpg"} kind @param {number} [index] @param {number} [count]
 */
export function exportName(d, kind, index = 0, count = 1) {
  const pad = (/** @type {number} */ n, /** @type {number} */ w = 2) => String(n).padStart(w, "0");
  const base = `scan-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (kind === "pdf") return `${base}.pdf`;
  if (count <= 1) return `${base}.jpg`;
  return `${base}-p${pad(index + 1, Math.max(2, String(count).length))}.jpg`;
}
