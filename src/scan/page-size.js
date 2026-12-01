/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Output size of a flattened page: its aspect ratio (from a paper size, or
// measured from the corners), its pixel size, and its size in the PDF.
import { dist } from "./geometry.js";

/** @typedef {"auto" | "letter" | "a4"} PageSizeId */
/** @typedef {import("./geometry.js").Point} Point */

/** Paper sizes in PDF points (1/72 in), portrait. */
export const PAPER = {
  letter: { label: "Letter (8.5 × 11 in)", width: 612, height: 792 },
  a4: { label: "A4 (210 × 297 mm)", width: 595.276, height: 841.89 },
};

/** Long side of a flattened page in pixels: about 300 dpi on Letter or A4. */
export const MAX_LONG_SIDE = 3300;
/** The long side never goes below this, so small photos still give readable pages. */
export const MIN_LONG_SIDE = 1200;

/**
 * The page's width and height as seen in the photo: the mean of opposite
 * edges. The ratio is close to the real page's for photos taken roughly
 * face-on.
 * @param {Point[]} q Ordered corners.
 */
export function measureQuad(q) {
  const width = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2;
  const height = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2;
  return { width, height };
}

/**
 * Pixel size of the flattened page, before rotation.
 * @param {Point[]} q Ordered corners in source pixels.
 * @param {PageSizeId} size
 * @param {number} [maxLong] Cap on the long side (smaller for previews).
 * @returns {{ width: number, height: number }}
 */
export function outputSize(q, size, maxLong = MAX_LONG_SIDE) {
  const m = measureQuad(q);
  const portrait = m.height >= m.width;
  let aspect; // width / height
  if (size === "auto") {
    aspect = m.height > 0 ? m.width / m.height : 1;
  } else {
    const p = PAPER[size];
    aspect = portrait ? p.width / p.height : p.height / p.width;
  }
  // As sharp as the photo allows, within [MIN, maxLong].
  const measuredLong = Math.max(m.width, m.height);
  const long = Math.min(maxLong, Math.max(Math.min(MIN_LONG_SIDE, maxLong), measuredLong));
  const width = aspect >= 1 ? long : long * aspect;
  const height = aspect >= 1 ? long / aspect : long;
  return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
}

/**
 * The page's size in the PDF, in points, after rotation. Paper sizes are
 * exact; "auto" pages are scaled so the long side is 11 in.
 * @param {PageSizeId} size
 * @param {number} pixelWidth @param {number} pixelHeight Size of the final (rotated) image.
 */
export function pdfPageSize(size, pixelWidth, pixelHeight) {
  const landscape = pixelWidth > pixelHeight;
  if (size !== "auto") {
    const p = PAPER[size];
    return landscape ? { width: p.height, height: p.width } : { width: p.width, height: p.height };
  }
  const k = 792 / Math.max(pixelWidth, pixelHeight);
  return { width: pixelWidth * k, height: pixelHeight * k };
}
