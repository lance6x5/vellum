/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// Injected into index.html?debug=1 by scripts/test-browser.mjs. The whole
// scan path with synthetic photos: upload, automatic corners, keyboard
// nudge, enhance, page list edits, PDF and JPEG export, start over.
(async () => {
  const results = [];
  const check = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail: ok ? undefined : String(detail) });
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, ms = 20000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const v = fn();
      if (v) return v;
      await sleep(50);
    }
    return null;
  };
  const visible = (id) => !$(id).hidden;
  const app = await waitFor(() => window.__vellum);
  if (!app) return [{ name: "app loaded with debug hooks", ok: false }];
  check("load-failure notice is removed once the app runs", !$("boot-error"));
  check("start page shows the version", /^\d+\.\d+\.\d+$/.test($("app-version").textContent), $("app-version").textContent);

  // A photo of a page: dark desk, light page in perspective, dark text lines.
  const photo = async (w, h, quad, name) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d");
    g.fillStyle = "#3a3632";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#ecebe6";
    g.beginPath();
    quad.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.closePath();
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = "#222";
    const [a, b, , d] = quad;
    for (let k = 0; k < 14; k++) {
      const t = 0.12 + k * 0.055;
      const x = a.x + (d.x - a.x) * t + (b.x - a.x) * 0.1;
      const y = a.y + (d.y - a.y) * t + (b.y - a.y) * 0.1;
      g.save();
      g.translate(x, y);
      g.rotate(Math.atan2(b.y - a.y, b.x - a.x));
      g.fillRect(0, 0, Math.hypot(b.x - a.x, b.y - a.y) * (0.75 - (k % 4) * 0.1), 7);
      g.restore();
    }
    g.restore();
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.92));
    return new File([blob], name, { type: "image/jpeg" });
  };
  const upload = (input, files) => {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    input.files = dt.files;
    input.dispatchEvent(new Event("change"));
  };

  // 1. One image: straight to the corners screen.
  const truth = [{ x: 460, y: 120 }, { x: 1120, y: 170 }, { x: 1180, y: 1100 }, { x: 400, y: 1060 }];
  upload($("file-upload"), [await photo(1600, 1200, truth, "page.jpg")]);
  check("one image opens the corners screen", await waitFor(() => visible("screen-adjust")));
  await sleep(100);
  const got = app.editor.corners();
  const err = Math.max(...truth.map((p, i) => Math.hypot(got[i].x - p.x, got[i].y - p.y)));
  check("page corners found automatically (within 1% of the width)", err < 16, `max error ${err.toFixed(1)} px`);
  check("status says the page was found", /Page found/.test($("adjust-status").textContent), $("adjust-status").textContent);
  const handles = [...document.querySelectorAll("#adjust-stage .corner")];
  check("four corner handles, each labeled", handles.length === 4 && handles.every((h) => /corner/.test(h.getAttribute("aria-label"))), handles.length);

  // Keyboard: arrow keys move the focused corner.
  handles[0].focus();
  const before = app.editor.corners()[0].x;
  handles[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  handles[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", shiftKey: true, bubbles: true }));
  const after = app.editor.corners()[0].x;
  check("arrow keys move a corner (Shift for bigger steps)", after < before - 20, `${before} -> ${after}`);
  check("moving a corner is announced", /Top-left corner/.test($("adjust-status").textContent), $("adjust-status").textContent);

  // Pointer drag on a handle.
  const h1 = handles[1];
  const r1 = h1.getBoundingClientRect();
  const start = app.editor.corners()[1];
  const opts = (x, y) => ({ bubbles: true, pointerId: 7, clientX: x, clientY: y, isPrimary: true, pointerType: "mouse" });
  h1.dispatchEvent(new PointerEvent("pointerdown", opts(r1.x + 22, r1.y + 22)));
  check("the loupe shows while dragging", !$("adjust-loupe").hidden);
  h1.dispatchEvent(new PointerEvent("pointermove", opts(r1.x + 22, r1.y + 42)));
  h1.dispatchEvent(new PointerEvent("pointerup", opts(r1.x + 22, r1.y + 42)));
  const moved = app.editor.corners()[1];
  check("dragging moves a corner", moved.y > start.y + 5 && Math.abs(moved.x - start.x) < 2, `${JSON.stringify(start)} -> ${JSON.stringify(moved)}`);
  check("the loupe hides after dragging", $("adjust-loupe").hidden);

  // Paper size, then on to enhance.
  $("size-pick").value = "letter";
  $("btn-adjust-ok").click();
  check("next opens the enhance screen", await waitFor(() => visible("screen-edit")));
  const canvas = $("edit-canvas");
  await waitFor(() => canvas.height > 300);
  check("preview is Letter-shaped", Math.abs(canvas.width / canvas.height - 8.5 / 11) < 0.01, `${canvas.width}×${canvas.height}`);
  const pixel = (x, y) => canvas.getContext("2d").getImageData(x, y, 1, 1).data;
  // The bottom-right corner was not moved by hand.
  const corner = pixel(canvas.width - 4, canvas.height - 4);
  check("flattened page has no desk at its corner", corner[0] > 150, Array.from(corner).join());

  const pickFilter = async (value) => {
    const r = document.querySelector(`input[name="filter"][value="${value}"]`);
    r.checked = true;
    r.dispatchEvent(new Event("change", { bubbles: true }));
    await sleep(120);
  };
  await pickFilter("bw");
  const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
  let other = 0, ink = 0;
  for (let i = 0; i < data.length; i += 4 * 97) {
    if (data[i] !== 0 && data[i] !== 255) other++;
    if (data[i] === 0) ink++;
  }
  check("clean black & white is pure black and white", other === 0, `${other} gray samples`);
  check("clean black & white keeps the text", ink > 20, `${ink} ink samples`);
  await pickFilter("grayscale");
  const gp = pixel(Math.round(canvas.width / 2), Math.round(canvas.height / 2));
  check("grayscale has equal channels", gp[0] === gp[1] && gp[1] === gp[2], Array.from(gp).join());

  const b = $("brightness");
  b.value = "30";
  b.dispatchEvent(new Event("input", { bubbles: true }));
  await sleep(120);
  check("brightness shows its value", $("brightness-out").textContent === "30");
  const w0 = canvas.width;
  const h0 = canvas.height;
  $("btn-rot-right").click();
  await sleep(150);
  check("rotate turns the preview", canvas.width === h0 && canvas.height === w0, `${canvas.width}×${canvas.height}`);
  $("btn-edit-done").click();
  check("done opens the page list", await waitFor(() => visible("screen-pages")));
  check("one page listed", $("page-list").children.length === 1);
  check("page row describes size and filter", /Letter.*Grayscale.*rotated 90°/.test($("page-list").textContent), $("page-list").textContent);

  // 2. Several images at once go straight to the list.
  const q2 = [{ x: 100, y: 80 }, { x: 700, y: 60 }, { x: 720, y: 560 }, { x: 90, y: 580 }];
  upload($("file-upload-more"), [await photo(800, 640, q2, "a.jpg"), await photo(640, 800, [{ x: 60, y: 50 }, { x: 580, y: 70 }, { x: 570, y: 740 }, { x: 70, y: 730 }], "b.jpg")]);
  check("several images are added as pages", await waitFor(() => $("page-list").children.length === 3), $("page-list").children.length);
  check("status says how many were added", /2 pages added/.test($("pages-status").textContent), $("pages-status").textContent);

  // Reorder, rotate, delete and undo.
  const ids = () => app.state.pages.map((p) => p.id);
  const order = ids();
  $("page-list").children[2].querySelector('[data-action="up"]').click();
  check("move up reorders", JSON.stringify(ids()) === JSON.stringify([order[0], order[2], order[1]]), ids());
  check("focus stays on the moved page's button", document.activeElement?.getAttribute("aria-label") === "Move page 2 up", document.activeElement?.getAttribute("aria-label"));
  $("page-list").children[0].querySelector('[data-action="down"]').click();
  check("move down reorders", ids()[1] === order[0], ids());
  $("page-list").children[2].querySelector('[data-action="rotate"]').click();
  check("rotate from the list", app.state.pages[2].rotation === 1);
  $("page-list").children[0].querySelector('[data-action="delete"]').click();
  check("delete removes the page", app.state.pages.length === 2);
  $("btn-undo").click();
  check("undo restores it in place", app.state.pages.length === 3 && ids()[0] === order[2], ids());

  // 3. Export.
  const pdf = await app.makePdf();
  const bytes = new Uint8Array(await pdf.arrayBuffer());
  const text = new TextDecoder("latin1").decode(bytes);
  check("PDF starts with the header", text.startsWith("%PDF-1.4"));
  check("PDF has three pages", (text.match(/\/Type \/Page /g) || []).length === 3 && /\/Count 3/.test(text));
  check("PDF embeds JPEGs", (text.match(/\/DCTDecode/g) || []).length === 3);
  const sx = Number(text.match(/startxref\n(\d+)/)[1]);
  check("PDF startxref points at the xref table", text.slice(sx, sx + 4) === "xref");
  check("PDF file is named by date", /^scan-\d{4}-\d{2}-\d{2}\.pdf$/.test(pdf.name), pdf.name);
  check("landscape-rotated Letter page is 792×612", /\/MediaBox \[0 0 792 612\]/.test(text), (text.match(/MediaBox \[[^\]]*\]/g) || []).join());
  const jpgs = await app.makeJpegs();
  const heads = await Promise.all(jpgs.map(async (f) => new Uint8Array(await f.slice(0, 2).arrayBuffer())));
  check("three JPEG files", jpgs.length === 3 && heads.every((h) => h[0] === 0xff && h[1] === 0xd8), jpgs.length);
  check("JPEG files are numbered", jpgs[2].name.endsWith("-p03.jpg"), jpgs.map((f) => f.name).join());
  $("btn-pdf").click();
  check("save as PDF reports the file", await waitFor(() => /Saved scan-.*\.pdf \(3 pages/.test($("export-status").textContent)), $("export-status").textContent);

  // 4. Start over.
  $("btn-start-over").click();
  check("start over asks first", visible("confirm-start-over") && /3 pages/.test($("confirm-text").textContent));
  $("btn-keep").click();
  check("keep cancels", !visible("confirm-start-over") && app.state.pages.length === 3);
  $("btn-start-over").click();
  $("btn-discard").click();
  check("discard clears everything and returns to the start", app.state.pages.length === 0 && visible("screen-start") && $("btn-to-pages").hidden);
  return results;
})();
