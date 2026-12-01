/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// A minimal multi-page PDF writer: one JPEG per page, embedded as-is with
// DCTDecode (no re-encoding, no library). Pure, so Node can test the
// structure and the cross-reference offsets.

/**
 * @typedef {object} PdfPage
 * @property {Uint8Array} jpeg JPEG bytes (baseline or progressive).
 * @property {number} width Page width in points (1/72 in).
 * @property {number} height Page height in points.
 */

/**
 * Read a JPEG's pixel size and number of color components from its SOF
 * marker.
 * @param {Uint8Array} jpeg
 * @returns {{ width: number, height: number, components: number }}
 */
export function jpegInfo(jpeg) {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error("Not a JPEG");
  let i = 2;
  while (i + 9 < jpeg.length) {
    if (jpeg[i] !== 0xff) throw new Error("Bad JPEG marker");
    const marker = jpeg[i + 1];
    if (marker === 0xff) {
      i++; // fill byte
      continue;
    }
    const len = (jpeg[i + 2] << 8) | jpeg[i + 3];
    // SOF0..SOF15, except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return {
        height: (jpeg[i + 5] << 8) | jpeg[i + 6],
        width: (jpeg[i + 7] << 8) | jpeg[i + 8],
        components: jpeg[i + 9],
      };
    }
    if (marker === 0xda) break; // start of scan before any SOF
    i += 2 + len;
  }
  throw new Error("JPEG has no frame header");
}

/**
 * @param {PdfPage[]} pages
 * @param {{ title?: string, date?: Date }} [meta]
 * @returns {Uint8Array<ArrayBuffer>}
 */
export function buildPdf(pages, meta = {}) {
  if (!pages.length) throw new Error("A PDF needs at least one page");
  const enc = new TextEncoder();
  /** @type {Uint8Array[]} */
  const parts = [];
  /** @type {number[]} */
  const offsets = []; // offsets[n - 1] is where object n starts
  let length = 0;
  /** @param {string | Uint8Array} p */
  const push = (p) => {
    const b = typeof p === "string" ? enc.encode(p) : p;
    parts.push(b);
    length += b.length;
  };
  /** @param {number} n @param {string} body */
  const obj = (n, body) => {
    offsets[n - 1] = length;
    push(`${n} 0 obj\n${body}\nendobj\n`);
  };

  // Object numbers: 1 catalog, 2 page tree, 3 info, then per page i:
  // page 4+3i, image 5+3i, content 6+3i.
  const pageObj = (/** @type {number} */ i) => 4 + 3 * i;
  push("%PDF-1.4\n");
  // A comment of high bytes so tools treat the file as binary.
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  const d = meta.date ?? new Date();
  const pad = (/** @type {number} */ n) => String(n).padStart(2, "0");
  const stamp = `D:${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
  const title = meta.title ? ` /Title ${pdfString(meta.title)}` : "";
  obj(3, `<< /Producer (Vellum)${title} /CreationDate (${stamp}) >>`);

  pages.forEach((page, i) => {
    const info = jpegInfo(page.jpeg);
    const W = num(page.width);
    const H = num(page.height);
    const p = pageObj(i);
    obj(p, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${p + 1} 0 R >> >> /Contents ${p + 2} 0 R >>`);
    const cs = info.components === 1 ? "/DeviceGray" : info.components === 4 ? "/DeviceCMYK" : "/DeviceRGB";
    offsets[p] = length;
    push(`${p + 1} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${info.width} /Height ${info.height} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`);
    push(page.jpeg);
    push("\nendstream\nendobj\n");
    const content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
    obj(p + 2, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });

  const xref = length;
  let table = `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) table += `${String(o).padStart(10, "0")} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** @param {number} n */
const num = (n) => String(Math.round(n * 1000) / 1000);

/**
 * A PDF literal string, ASCII only (other characters become "?").
 * @param {string} s
 */
function pdfString(s) {
  return `(${s.replace(/[^\x20-\x7e]/g, "?").replace(/([\\()])/g, "\\$1")})`;
}
