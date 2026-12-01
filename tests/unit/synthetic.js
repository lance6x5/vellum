/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// Synthetic photos of a page for the unit tests: a background, a filled
// quadrilateral (the page), and some dark "text" lines inside it.

/** Inside a convex polygon given clockwise on screen. */
export function inside(poly, x, y) {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) < 0) return false;
  }
  return true;
}

/**
 * @param {number} w @param {number} h @param {{x:number,y:number}[]} quad
 * @param {{ bg?: number, page?: number, noise?: number, text?: boolean, seed?: number }} [o]
 */
export function synthPage(w, h, quad, { bg = 60, page = 225, noise = 6, text = true, seed = 1 } = {}) {
  const data = new Uint8ClampedArray(w * h * 4);
  let s = seed;
  const rand = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) - 0.5;
  // Text lines in page coordinates via bilinear interpolation of the quad.
  const at = (u, v) => ({
    x: (1 - v) * ((1 - u) * quad[0].x + u * quad[1].x) + v * ((1 - u) * quad[3].x + u * quad[2].x),
    y: (1 - v) * ((1 - u) * quad[0].y + u * quad[1].y) + v * ((1 - u) * quad[3].y + u * quad[2].y),
  });
  const lines = [];
  if (text) {
    for (let k = 0; k < 12; k++) {
      const v = 0.12 + k * 0.065;
      lines.push([at(0.12, v), at(0.85 - (k % 3) * 0.1, v + 0.012), at(0.85 - (k % 3) * 0.1, v + 0.03), at(0.12, v + 0.018)]);
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const px = x + ox, py = y + oy;
        let v = bg;
        if (inside(quad, px, py)) {
          v = page - (x / w) * 25; // uneven light
          for (const l of lines) if (inside(l, px, py)) v = 40;
        }
        acc += v;
      }
      const v = acc / 4 + rand() * noise * 2;
      const i = (y * w + x) * 4;
      data[i] = v;
      data[i + 1] = v * 0.98;
      data[i + 2] = v * 0.95;
      data[i + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}
