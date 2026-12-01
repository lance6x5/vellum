/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Enhance filters on RGBA pixel buffers. Pure, so Node can test them.
//   original   colors as photographed
//   grayscale  luma only
//   bw         "clean black and white": adaptive threshold for crisp text
//              on uneven lighting (Bradley-Roth, with an integral image)
// Brightness and contrast apply first, to every filter.

/** @typedef {"original" | "grayscale" | "bw"} FilterId */
/** @typedef {{ filter: FilterId, brightness: number, contrast: number }} Enhance brightness, contrast: -100..100 */
/** @typedef {import("./warp.js").Pixels} Pixels */

export const FILTERS = /** @type {const} */ ([
  { id: "original", label: "Original" },
  { id: "grayscale", label: "Grayscale" },
  { id: "bw", label: "Clean black & white" },
]);

/** @type {Enhance} */
export const DEFAULT_ENHANCE = { filter: "original", brightness: 0, contrast: 0 };

/** Rec. 601 luma, as an integer 0..255. @param {number} r @param {number} g @param {number} b */
export const luma = (r, g, b) => Math.round(0.299 * r + 0.587 * g + 0.114 * b);

/**
 * Lookup table for brightness and contrast, both -100..100. Contrast pivots
 * on mid-gray; brightness shifts by up to ±128 levels.
 * @param {number} brightness @param {number} contrast
 * @returns {Uint8ClampedArray}
 */
export function toneTable(brightness, contrast) {
  const c = Math.max(-100, Math.min(100, contrast)) * 2.55;
  const f = (259 * (c + 255)) / (255 * (259 - c));
  const b = Math.max(-100, Math.min(100, brightness)) * 1.28;
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = f * (v - 128) + 128 + b;
  return lut;
}

/**
 * Apply an enhancement and return a new buffer (the input is not changed).
 * @param {Pixels} src @param {Enhance} e
 * @returns {Pixels}
 */
export function applyEnhance(src, e) {
  const { width, height } = src;
  const n = width * height;
  const out = new Uint8ClampedArray(src.data);
  if (e.brightness !== 0 || e.contrast !== 0) {
    const lut = toneTable(e.brightness, e.contrast);
    for (let i = 0; i < out.length; i += 4) {
      out[i] = lut[out[i]];
      out[i + 1] = lut[out[i + 1]];
      out[i + 2] = lut[out[i + 2]];
    }
  }
  if (e.filter === "original") return { data: out, width, height };
  const gray = new Uint8Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) gray[p] = luma(out[i], out[i + 1], out[i + 2]);
  const level = e.filter === "bw" ? adaptiveThreshold(gray, width, height) : gray;
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    out[i] = out[i + 1] = out[i + 2] = level[p];
    out[i + 3] = 255;
  }
  return { data: out, width, height };
}

/**
 * Bradley-Roth adaptive threshold: a pixel is ink if it's more than `k`
 * darker than the mean of its neighborhood. The window scales with the page
 * so a preview and the full-size export look the same.
 * @param {Uint8Array} gray @param {number} width @param {number} height
 * @param {{ windowFraction?: number, k?: number }} [opts]
 * @returns {Uint8Array} 0 (ink) or 255 (paper) per pixel.
 */
export function adaptiveThreshold(gray, width, height, { windowFraction = 1 / 24, k = 0.12 } = {}) {
  const half = Math.max(4, Math.round((Math.max(width, height) * windowFraction) / 2));
  // Integral image with a zero row and column, in doubles (no overflow).
  const W = width + 1;
  const integral = new Float64Array(W * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += gray[y * width + x];
      integral[(y + 1) * W + x + 1] = integral[y * W + x + 1] + row;
    }
  }
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - half);
    const y1 = Math.min(height, y + half + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - half);
      const x1 = Math.min(width, x + half + 1);
      const count = (x1 - x0) * (y1 - y0);
      const sum = integral[y1 * W + x1] - integral[y0 * W + x1] - integral[y1 * W + x0] + integral[y0 * W + x0];
      const v = gray[y * width + x];
      out[y * width + x] = v * count < sum * (1 - k) ? 0 : 255;
    }
  }
  return out;
}
