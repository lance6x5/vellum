/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPdf, jpegInfo } from "../../src/export/pdf.js";

/** A tiny fake JPEG: SOI, APP0, SOF0 (w×h, n components), SOS, EOI. Enough for the writer. */
function fakeJpeg(w, h, components = 3) {
  return new Uint8Array([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x06, 0x4a, 0x46, 0x49, 0x46,
    0xff, 0xc0, 0x00, 8 + 3 * components, 8, h >> 8, h & 255, w >> 8, w & 255, components,
    ...Array.from({ length: components }, (_, i) => [i + 1, 0x11, 0]).flat(),
    0xff, 0xda, 0x00, 0x02,
    0x12, 0x34,
    0xff, 0xd9,
  ]);
}

const latin1 = (bytes) => Buffer.from(bytes).toString("latin1");

test("jpegInfo reads size and components from the frame header", () => {
  assert.deepEqual(jpegInfo(fakeJpeg(1700, 2200)), { width: 1700, height: 2200, components: 3 });
  assert.equal(jpegInfo(fakeJpeg(10, 10, 1)).components, 1);
  assert.throws(() => jpegInfo(new Uint8Array([1, 2, 3])));
});

test("multi-page PDF: header, page tree, images, and exact xref offsets", () => {
  const pages = [
    { jpeg: fakeJpeg(850, 1100), width: 612, height: 792 },
    { jpeg: fakeJpeg(1100, 850, 1), width: 792, height: 612 },
    { jpeg: fakeJpeg(500, 1000), width: 396, height: 792 },
  ];
  const pdf = buildPdf(pages, { title: "Scan (test)", date: new Date(Date.UTC(2026, 10, 30, 12, 0, 0)) });
  const s = latin1(pdf);
  assert.ok(s.startsWith("%PDF-1.4\n"));
  assert.ok(s.endsWith("%%EOF\n"));
  assert.match(s, /\/Type \/Pages \/Kids \[4 0 R 7 0 R 10 0 R\] \/Count 3/);
  assert.equal((s.match(/\/Type \/Page /g) ?? []).length, 3);
  assert.match(s, /\/MediaBox \[0 0 792 612\]/);
  assert.match(s, /\/Width 1100 \/Height 850 \/ColorSpace \/DeviceGray/);
  assert.equal((s.match(/\/Filter \/DCTDecode/g) ?? []).length, 3);
  assert.match(s, /\/Title \(Scan \\\(test\\\)\)/);
  assert.match(s, /\/CreationDate \(D:20261130120000Z\)/);

  // startxref points at the xref table, and every entry points at "n 0 obj".
  const startxref = Number(s.match(/startxref\n(\d+)\n%%EOF\n$/)[1]);
  assert.equal(s.slice(startxref, startxref + 5), "xref\n");
  const head = s.slice(startxref).match(/^xref\n0 (\d+)\n/);
  const count = Number(head[1]);
  assert.equal(count, 1 + 3 + 3 * pages.length);
  const entries = s.slice(startxref + head[0].length).split("\n").slice(0, count);
  assert.equal(entries[0], "0000000000 65535 f ");
  for (let n = 1; n < count; n++) {
    assert.match(entries[n], /^\d{10} 00000 n $/);
    const off = Number(entries[n].slice(0, 10));
    assert.equal(s.slice(off, off + `${n} 0 obj`.length), `${n} 0 obj`, `object ${n}`);
  }
  assert.match(s, new RegExp(`/Size ${count} /Root 1 0 R`));

  // The first image stream holds the JPEG bytes unchanged.
  const firstJpeg = s.indexOf("stream\n", s.indexOf("/Subtype /Image")) + 7;
  assert.deepEqual(Array.from(pdf.slice(firstJpeg, firstJpeg + pages[0].jpeg.length)), Array.from(pages[0].jpeg));
});

test("refuses an empty document", () => {
  assert.throws(() => buildPdf([]));
});
