/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Perspective correction: map the four page corners onto a flat rectangle
// and resample with bilinear interpolation. Works on plain RGBA pixel
// buffers (ImageData or a look-alike), so Node can test it.
import { homography, applyHomography } from "./geometry.js";

/** @typedef {{ data: Uint8ClampedArray, width: number, height: number }} Pixels */
/** @typedef {import("./geometry.js").Point} Point */

/**
 * @param {Pixels} src
 * @param {Point[]} quad Ordered page corners in src pixels.
 * @param {number} outW @param {number} outH
 * @returns {Pixels}
 */
export function warpPerspective(src, quad, outW, outH) {
  // Map output pixel centers back to the source: dst rectangle -> src quad.
  const H = homography(
    [
      { x: 0, y: 0 },
      { x: outW, y: 0 },
      { x: outW, y: outH },
      { x: 0, y: outH },
    ],
    quad,
  );
  const out = new Uint8ClampedArray(outW * outH * 4);
  const s = src.data;
  const sw = src.width;
  const sh = src.height;
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = H;
  let o = 0;
  for (let y = 0; y < outH; y++) {
    const v = y + 0.5;
    for (let x = 0; x < outW; x++) {
      const u = x + 0.5;
      const w = h6 * u + h7 * v + h8;
      // Source position, shifted so integer coordinates are pixel centers.
      let sx = (h0 * u + h1 * v + h2) / w - 0.5;
      let sy = (h3 * u + h4 * v + h5) / w - 0.5;
      if (sx < 0) sx = 0;
      else if (sx > sw - 1) sx = sw - 1;
      if (sy < 0) sy = 0;
      else if (sy > sh - 1) sy = sh - 1;
      const x0 = sx | 0;
      const y0 = sy | 0;
      const x1 = x0 + 1 < sw ? x0 + 1 : x0;
      const y1 = y0 + 1 < sh ? y0 + 1 : y0;
      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;
      out[o] = s[i00] * w00 + s[i10] * w10 + s[i01] * w01 + s[i11] * w11;
      out[o + 1] = s[i00 + 1] * w00 + s[i10 + 1] * w10 + s[i01 + 1] * w01 + s[i11 + 1] * w11;
      out[o + 2] = s[i00 + 2] * w00 + s[i10 + 2] * w10 + s[i01 + 2] * w01 + s[i11 + 2] * w11;
      out[o + 3] = 255;
      o += 4;
    }
  }
  return { data: out, width: outW, height: outH };
}

/**
 * Where an output pixel comes from in the source, for tests and the loupe.
 * @param {Point[]} quad @param {number} outW @param {number} outH @param {Point} p
 */
export function sourcePointFor(quad, outW, outH, p) {
  const H = homography(
    [
      { x: 0, y: 0 },
      { x: outW, y: 0 },
      { x: outW, y: outH },
      { x: 0, y: outH },
    ],
    quad,
  );
  return applyHomography(H, p);
}

/**
 * Rotate pixels by a multiple of 90° clockwise.
 * @param {Pixels} src @param {number} quarterTurns 0..3
 * @returns {Pixels}
 */
export function rotatePixels(src, quarterTurns) {
  const t = ((quarterTurns % 4) + 4) % 4;
  if (t === 0) return src;
  const { width: w, height: h, data } = src;
  const ow = t === 2 ? w : h;
  const oh = t === 2 ? h : w;
  const out = new Uint8ClampedArray(ow * oh * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let nx, ny;
      if (t === 1) { nx = h - 1 - y; ny = x; }
      else if (t === 2) { nx = w - 1 - x; ny = h - 1 - y; }
      else { nx = y; ny = w - 1 - x; }
      const i = (y * w + x) * 4;
      const j = (ny * ow + nx) * 4;
      out[j] = data[i];
      out[j + 1] = data[i + 1];
      out[j + 2] = data[i + 2];
      out[j + 3] = data[i + 3];
    }
  }
  return { data: out, width: ow, height: oh };
}
