/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Browser glue between images and the pure pixel code: decode, detect,
// flatten, enhance, rotate, and encode. Everything stays in memory.
import { detectQuad } from "../scan/detect.js";
import { defaultQuad, scaleQuad } from "../scan/geometry.js";
import { warpPerspective, rotatePixels } from "../scan/warp.js";
import { applyEnhance } from "../scan/filters.js";
import { outputSize } from "../scan/page-size.js";

/** @typedef {import("../scan/warp.js").Pixels} Pixels */
/** @typedef {import("../scan/geometry.js").Quad} Quad */
/** @typedef {ImageBitmap | HTMLCanvasElement} Source */
/** @typedef {import("../app/pages.js").Page<Source>} Page */

/** Photos larger than this (long side) are scaled down on import to save memory. */
export const MAX_SOURCE = 4096;
/** Detection reads a copy this size (it works at half that internally). */
const DETECT_SIZE = 1024;

/**
 * @param {number} w @param {number} h
 * @returns {HTMLCanvasElement}
 */
export function makeCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** @param {HTMLCanvasElement} c */
export function ctx2d(c) {
  return /** @type {CanvasRenderingContext2D} */ (c.getContext("2d", { willReadFrequently: true }));
}

/**
 * Decode an image file (EXIF orientation applied), scaled down if huge.
 * @param {Blob} file
 * @returns {Promise<{ source: Source, width: number, height: number }>}
 */
export async function decodeImage(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  return limitSize(bmp);
}

/**
 * @param {ImageBitmap | HTMLCanvasElement} img
 * @returns {Promise<{ source: Source, width: number, height: number }>}
 */
export async function limitSize(img) {
  const long = Math.max(img.width, img.height);
  if (long <= MAX_SOURCE) return { source: img, width: img.width, height: img.height };
  const s = MAX_SOURCE / long;
  const w = Math.round(img.width * s);
  const h = Math.round(img.height * s);
  const bmp = await createImageBitmap(img, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" });
  if (img instanceof ImageBitmap) img.close();
  return { source: bmp, width: w, height: h };
}

/**
 * Pixels of a drawable, scaled so the long side is at most `maxLong`.
 * @param {CanvasImageSource} img @param {number} w @param {number} h @param {number} maxLong
 * @returns {{ pixels: Pixels, scale: number }}
 */
export function pixelsOf(img, w, h, maxLong) {
  const scale = Math.min(1, maxLong / Math.max(w, h));
  const c = makeCanvas(w * scale, h * scale);
  const g = ctx2d(c);
  g.imageSmoothingQuality = "high";
  g.drawImage(img, 0, 0, c.width, c.height);
  const data = g.getImageData(0, 0, c.width, c.height);
  return { pixels: data, scale: c.width / w };
}

/**
 * Find the page in an image.
 * @param {CanvasImageSource} img @param {number} w @param {number} h
 * @returns {{ corners: Quad, detected: boolean }}
 */
export function findPage(img, w, h) {
  const { pixels, scale } = pixelsOf(img, w, h, DETECT_SIZE);
  const d = detectQuad(pixels);
  if (!d) return { corners: defaultQuad(w, h), detected: false };
  return { corners: scaleQuad(d.quad, 1 / scale), detected: true };
}

/**
 * The flattened page before filters, at most `maxLong` px on its long side.
 * Reads the source at about twice the output resolution, not more.
 * @param {Page} page @param {number} maxLong
 * @returns {Pixels}
 */
export function flatten(page, maxLong) {
  const out = outputSize(page.corners, page.size, maxLong);
  const want = 2 * Math.max(out.width, out.height);
  const srcLong = Math.max(page.sourceWidth, page.sourceHeight);
  const { pixels, scale } = pixelsOf(page.source, page.sourceWidth, page.sourceHeight, Math.min(srcLong, want));
  return warpPerspective(pixels, scaleQuad(page.corners, scale), out.width, out.height);
}

/**
 * Filters and rotation on a flattened page.
 * @param {Pixels} flat @param {Page} page
 * @returns {Pixels}
 */
export function finish(flat, page) {
  return rotatePixels(applyEnhance(flat, page), page.rotation);
}

/**
 * @param {Pixels} px @param {HTMLCanvasElement} [canvas] Reused if given.
 * @returns {HTMLCanvasElement}
 */
export function toCanvas(px, canvas = makeCanvas(px.width, px.height)) {
  canvas.width = px.width;
  canvas.height = px.height;
  const data = px instanceof ImageData ? px : new ImageData(/** @type {Uint8ClampedArray<ArrayBuffer>} */ (px.data), px.width, px.height);
  ctx2d(canvas).putImageData(data, 0, 0);
  return canvas;
}

/**
 * A small copy of a canvas, for the page list.
 * @param {HTMLCanvasElement} src @param {number} maxLong
 */
export function thumbnail(src, maxLong) {
  const s = Math.min(1, maxLong / Math.max(src.width, src.height));
  const c = makeCanvas(src.width * s, src.height * s);
  const g = ctx2d(c);
  g.imageSmoothingQuality = "high";
  g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/**
 * @param {HTMLCanvasElement} canvas @param {number} quality 0..1
 * @returns {Promise<Blob>}
 */
export function toJpeg(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't encode the page as JPEG"))), "image/jpeg", quality);
  });
}

/** Let the browser paint between heavy steps. */
export const breathe = () => new Promise((r) => setTimeout(r, 0));
