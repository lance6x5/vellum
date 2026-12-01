/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Vellum: screens and wiring. Start -> camera or images -> corners ->
// enhance -> pages -> PDF or JPEG. All images stay in this tab's memory.
import { makePage, movePage, rotate, exportName } from "./pages.js";
import { VERSION } from "./version.js";
import { defaultQuad, orderCorners, isConvex } from "../scan/geometry.js";
import { FILTERS } from "../scan/filters.js";
import { PAPER, pdfPageSize, MAX_LONG_SIDE } from "../scan/page-size.js";
import { buildPdf } from "../export/pdf.js";
import { CornerEditor } from "../ui/corners.js";
import { startCamera, stopCamera, listCameras, grabFrame, cameraErrorText } from "../ui/camera.js";
import {
  decodeImage, limitSize, findPage, flatten, finish, toCanvas, thumbnail, toJpeg, breathe, pixelsOf,
} from "../ui/render.js";
import { detectQuad } from "../scan/detect.js";

/** @typedef {import("../ui/render.js").Source} Source */
/** @typedef {import("../ui/render.js").Page} Page */
/** @typedef {import("../scan/geometry.js").Quad} Quad */
/** @typedef {import("../scan/page-size.js").PageSizeId} PageSizeId */
/** @typedef {import("../scan/filters.js").FilterId} FilterId */
/** @typedef {import("../scan/warp.js").Pixels} Pixels */
/**
 * @typedef {object} Draft An image whose corners are being set.
 * @property {Source} source @property {number} w @property {number} h
 * @property {Quad} corners @property {boolean} detected @property {PageSizeId} size
 * @property {number | null} pageId Set when editing an existing page.
 * @property {"camera" | "upload" | "page"} origin
 */

const PREVIEW_LONG = 1400;
const THUMB_LONG = 360;

/** @param {string} id */
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
/** @template {HTMLElement} T @param {string} id @returns {T} */
const el = (id) => /** @type {T} */ (/** @type {unknown} */ (document.getElementById(id)));

document.getElementById("boot-error")?.remove();
$("app-version").textContent = VERSION;

const state = {
  /** @type {Page[]} */
  pages: [],
  /** @type {Draft | null} */
  draft: null,
  /** @type {Page | null} */
  editing: null,
  /** Settings carried to new pages. */
  defaults: { size: /** @type {PageSizeId} */ ("auto"), filter: /** @type {FilterId} */ ("original"), brightness: 0, contrast: 0 },
  /** @type {{ page: Page, index: number } | null} */
  lastDeleted: null,
  cameraDevice: "",
};

/** Flattened pixels per page, for the editor preview and the thumbnail. */
const flatCache = new Map(/** @type {[string, Pixels][]} */ ([]));
/** @type {Map<number, HTMLCanvasElement>} */
const thumbs = new Map();

/** @param {Page} p @param {number} long */
const flatKey = (p, long) => `${p.id}|${long}|${p.size}|${p.corners.map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(";")}`;

/** @param {Page} p @param {number} long */
function flatFor(p, long) {
  const key = flatKey(p, long);
  let f = flatCache.get(key);
  if (!f) {
    for (const k of flatCache.keys()) if (k.startsWith(`${p.id}|${long}|`)) flatCache.delete(k);
    f = flatten(p, long);
    flatCache.set(key, f);
  }
  return f;
}

/** @param {Page} p */
function dropCaches(p) {
  for (const k of flatCache.keys()) if (k.startsWith(`${p.id}|`)) flatCache.delete(k);
  thumbs.delete(p.id);
}

/** @param {Page} p */
function updateThumb(p) {
  thumbs.set(p.id, thumbnail(toCanvas(finish(flatFor(p, THUMB_LONG), p)), THUMB_LONG));
}

// ---------------------------------------------------------------- screens

const SCREENS = ["start", "camera", "adjust", "edit", "pages"];
/** @param {string} name */
function show(name) {
  for (const s of SCREENS) $(`screen-${s}`).hidden = s !== name;
  if (name !== "camera") stopLive();
  const heading = /** @type {HTMLElement | null} */ (document.querySelector(`#screen-${name} h1, #screen-${name} h2`));
  if (heading && name !== "start") {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: false });
  }
  window.scrollTo(0, 0);
  if (name === "start") $("btn-to-pages").hidden = state.pages.length === 0;
}

// ---------------------------------------------------------------- start

el("file-camera-app").closest("label")?.toggleAttribute("hidden", !matchMedia("(pointer: coarse)").matches);
$("btn-camera").addEventListener("click", () => openCamera());
$("btn-to-pages").addEventListener("click", () => openPages());
for (const id of ["file-upload", "file-camera-app", "file-upload-more", "file-upload-fallback"]) {
  const input = el(/** @type {string} */ (id));
  input.addEventListener("change", async () => {
    const files = [.../** @type {HTMLInputElement} */ (input).files ?? []];
    /** @type {HTMLInputElement} */ (input).value = "";
    if (files.length) await addFiles(files, id === "file-camera-app" ? "camera" : "upload");
  });
}

/**
 * @param {File[]} files @param {"camera" | "upload"} origin
 */
async function addFiles(files, origin) {
  const errorEl = state.pages.length && !$("screen-pages").hidden ? $("export-error") : $("start-error");
  errorEl.hidden = true;
  setStatus(`Opening ${files.length === 1 ? "the image" : `${files.length} images`}…`);
  /** @type {string[]} */
  const failed = [];
  /** @type {Draft[]} */
  const drafts = [];
  for (const f of files) {
    try {
      const { source, width, height } = await decodeImage(f);
      const { corners, detected } = findPage(source, width, height);
      drafts.push({ source, w: width, h: height, corners, detected, size: state.defaults.size, pageId: null, origin });
    } catch {
      failed.push(f.name || "image");
    }
    await breathe();
  }
  if (failed.length) {
    errorEl.textContent = `Couldn't open ${failed.join(", ")}. Try a JPEG or PNG.`;
    errorEl.hidden = false;
  }
  setStatus("");
  if (drafts.length === 1) {
    openAdjust(drafts[0]);
  } else if (drafts.length > 1) {
    for (const d of drafts) {
      const p = makePage(d.source, d.w, d.h, d.corners, d.detected, { ...state.defaults });
      state.pages.push(p);
      updateThumb(p);
    }
    const missed = drafts.filter((d) => !d.detected).length;
    openPages(`${drafts.length} pages added.${missed ? ` On ${missed === 1 ? "one" : missed} of them the page edges weren't found; check the corners with Edit.` : ""}`);
  }
}

/** @param {string} text */
function setStatus(text) {
  const s = !$("screen-pages").hidden ? $("pages-status") : null;
  if (s) s.textContent = text;
}

// ---------------------------------------------------------------- camera

const video = el("video");
const shutter = () => /** @type {HTMLButtonElement} */ (el("btn-shutter"));
/** @type {number | undefined} */
let liveTimer;

async function openCamera() {
  show("camera");
  $("camera-problem").hidden = true;
  $("camera-count").textContent = state.pages.length ? `${state.pages.length} page${state.pages.length === 1 ? "" : "s"}` : "";
  shutter().disabled = true;
  try {
    const { deviceId } = await startCamera(/** @type {HTMLVideoElement} */ (video), state.cameraDevice || undefined);
    state.cameraDevice = deviceId;
    shutter().disabled = false;
    el("btn-shutter").focus();
    const cams = await listCameras();
    const pick = /** @type {HTMLSelectElement} */ (el("camera-pick"));
    $("camera-pick-wrap").hidden = cams.length < 2;
    pick.replaceChildren(...cams.map((c, i) => new Option(c.label || `Camera ${i + 1}`, c.deviceId, false, c.deviceId === deviceId)));
    startLive();
  } catch (err) {
    $("camera-problem-text").textContent = cameraErrorText(err);
    $("camera-problem").hidden = false;
    el("btn-camera-back").focus();
  }
}

el("camera-pick").addEventListener("change", async () => {
  state.cameraDevice = /** @type {HTMLSelectElement} */ (el("camera-pick")).value;
  await openCamera();
});
$("btn-camera-close").addEventListener("click", () => closeCamera());
$("btn-camera-back").addEventListener("click", () => closeCamera());
function closeCamera() {
  stopCamera(/** @type {HTMLVideoElement} */ (video));
  if (state.pages.length) openPages();
  else show("start");
}

$("btn-shutter").addEventListener("click", async () => {
  const v = /** @type {HTMLVideoElement} */ (video);
  if (!v.videoWidth) return;
  shutter().disabled = true;
  const frame = grabFrame(v);
  stopCamera(v);
  const { source, width, height } = await limitSize(frame);
  const { corners, detected } = findPage(source, width, height);
  openAdjust({ source, w: width, h: height, corners, detected, size: state.defaults.size, pageId: null, origin: "camera" });
});

/** Outline the page live over the camera, about twice a second. */
function startLive() {
  stopLive();
  const v = /** @type {HTMLVideoElement} */ (video);
  const poly = $("live-poly");
  liveTimer = window.setInterval(() => {
    if (!v.videoWidth || v.paused) return;
    const { pixels, scale } = pixelsOf(v, v.videoWidth, v.videoHeight, 320);
    const d = detectQuad(pixels);
    const svg = /** @type {SVGSVGElement} */ (/** @type {unknown} */ ($("live-quad")));
    const r = v.getBoundingClientRect();
    svg.setAttribute("viewBox", `0 0 ${r.width} ${r.height}`);
    if (!d) {
      poly.setAttribute("points", "");
      $("camera-hint").textContent = "Fit the page in the frame.";
      return;
    }
    // object-fit: cover
    const k = Math.max(r.width / v.videoWidth, r.height / v.videoHeight);
    const ox = (r.width - v.videoWidth * k) / 2;
    const oy = (r.height - v.videoHeight * k) / 2;
    poly.setAttribute("points", d.quad.map((p) => `${(ox + (p.x / scale) * k).toFixed(1)},${(oy + (p.y / scale) * k).toFixed(1)}`).join(" "));
    $("camera-hint").textContent = "Page found. Hold steady and take the photo.";
  }, 450);
}
function stopLive() {
  if (liveTimer) clearInterval(liveTimer);
  liveTimer = undefined;
  $("live-poly").setAttribute("points", "");
}

// ---------------------------------------------------------------- corners

const editor = new CornerEditor({
  stage: $("adjust-stage"),
  canvas: el("adjust-canvas"),
  svg: /** @type {SVGSVGElement} */ (/** @type {unknown} */ ($("adjust-svg"))),
  poly: /** @type {SVGPolygonElement} */ (/** @type {unknown} */ ($("adjust-poly"))),
  loupe: el("adjust-loupe"),
  status: $("adjust-status"),
  onChange: (q) => {
    /** @type {HTMLButtonElement} */ (el("btn-adjust-ok")).disabled = !isConvex(orderCorners(q));
  },
});

/** @param {Draft} d */
function openAdjust(d) {
  state.draft = d;
  show("adjust");
  editor.setImage(d.source, d.w, d.h, d.corners);
  /** @type {HTMLSelectElement} */ (el("size-pick")).value = d.size;
  $("adjust-status").textContent = d.detected ? "Page found. Check the corners." : "The page edges weren't found. Drag the corners onto the page's corners.";
  $("btn-adjust-ok").textContent = d.origin === "camera" ? "Save page" : "Next: enhance";
}

$("btn-detect").addEventListener("click", () => {
  const d = state.draft;
  if (!d) return;
  const r = findPage(d.source, d.w, d.h);
  editor.setCorners(r.corners);
  $("adjust-status").textContent = r.detected ? "Page found." : "The page edges weren't found. Set the corners by hand.";
});
$("btn-whole").addEventListener("click", () => {
  const d = state.draft;
  if (d) editor.setCorners(defaultQuad(d.w, d.h, 0));
});
$("btn-adjust-cancel").addEventListener("click", () => {
  const d = state.draft;
  state.draft = null;
  if (!d) return show("start");
  if (d.pageId !== null && state.editing) return openEdit(state.editing);
  if (d.origin === "camera") return openCamera();
  if (state.pages.length) return openPages();
  show("start");
});
$("btn-adjust-ok").addEventListener("click", () => {
  const p = commitDraft();
  if (!p) return;
  if (state.draft?.origin === "camera") {
    state.draft = null;
    openCamera();
  } else {
    state.draft = null;
    openEdit(p);
  }
});

/** Save the corners and size to the page (new or existing). */
function commitDraft() {
  const d = state.draft;
  if (!d) return null;
  const corners = orderCorners(editor.corners());
  const size = /** @type {PageSizeId} */ (/** @type {HTMLSelectElement} */ (el("size-pick")).value);
  state.defaults.size = size;
  let p = d.pageId !== null ? state.pages.find((x) => x.id === d.pageId) : undefined;
  if (p) {
    p.corners = corners;
    p.size = size;
    p.detected = p.detected && JSON.stringify(corners) === JSON.stringify(d.corners);
    dropCaches(p);
  } else {
    p = makePage(d.source, d.w, d.h, corners, d.detected, { ...state.defaults, size });
    state.pages.push(p);
  }
  updateThumb(p);
  return p;
}

// ---------------------------------------------------------------- enhance

const editCanvas = el("edit-canvas");
/** @type {number | undefined} */
let editFrame;

/** @param {Page} p */
function openEdit(p) {
  state.editing = p;
  show("edit");
  $("edit-number").textContent = String(state.pages.indexOf(p) + 1);
  syncEditControls();
  renderEdit();
}

function syncEditControls() {
  const p = state.editing;
  if (!p) return;
  for (const r of /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll('input[name="filter"]'))) r.checked = r.value === p.filter;
  /** @type {HTMLInputElement} */ (el("brightness")).value = String(p.brightness);
  /** @type {HTMLInputElement} */ (el("contrast")).value = String(p.contrast);
  $("brightness-out").textContent = String(p.brightness);
  $("contrast-out").textContent = String(p.contrast);
}

function renderEdit() {
  if (editFrame) cancelAnimationFrame(editFrame);
  editFrame = requestAnimationFrame(() => {
    editFrame = undefined;
    const p = state.editing;
    if (!p) return;
    toCanvas(finish(flatFor(p, PREVIEW_LONG), p), /** @type {HTMLCanvasElement} */ (editCanvas));
    const f = FILTERS.find((x) => x.id === p.filter)?.label ?? "";
    editCanvas.setAttribute("aria-label", `Preview of page ${state.pages.indexOf(p) + 1}: ${f}, brightness ${p.brightness}, contrast ${p.contrast}`);
  });
}

for (const r of document.querySelectorAll('input[name="filter"]')) {
  r.addEventListener("change", () => {
    const p = state.editing;
    if (!p) return;
    p.filter = /** @type {FilterId} */ (/** @type {HTMLInputElement} */ (r).value);
    afterEdit();
  });
}
for (const id of ["brightness", "contrast"]) {
  el(id).addEventListener("input", () => {
    const p = state.editing;
    if (!p) return;
    const v = Number(/** @type {HTMLInputElement} */ (el(id)).value);
    if (id === "brightness") p.brightness = v;
    else p.contrast = v;
    $(`${id}-out`).textContent = String(v);
    afterEdit();
  });
}
$("btn-rot-left").addEventListener("click", () => turn(-1));
$("btn-rot-right").addEventListener("click", () => turn(1));
/** @param {number} t */
function turn(t) {
  const p = state.editing;
  if (!p) return;
  p.rotation = rotate(p.rotation, t);
  afterEdit();
}
$("btn-reset").addEventListener("click", () => {
  const p = state.editing;
  if (!p) return;
  Object.assign(p, { filter: "original", brightness: 0, contrast: 0, rotation: 0 });
  syncEditControls();
  afterEdit();
});
$("btn-edit-corners").addEventListener("click", () => {
  const p = state.editing;
  if (!p) return;
  openAdjust({ source: p.source, w: p.sourceWidth, h: p.sourceHeight, corners: p.corners, detected: p.detected, size: p.size, pageId: p.id, origin: "page" });
});
$("btn-edit-done").addEventListener("click", () => {
  const p = state.editing;
  if (p) updateThumb(p);
  state.editing = null;
  openPages();
});
function afterEdit() {
  const p = state.editing;
  if (p && /** @type {HTMLInputElement} */ (el("apply-all")).checked) {
    Object.assign(state.defaults, { filter: p.filter, brightness: p.brightness, contrast: p.contrast });
  }
  renderEdit();
}

// ---------------------------------------------------------------- pages

/** @param {string} [status] */
function openPages(status = "") {
  show("pages");
  renderPages();
  $("pages-status").textContent = status;
}

function renderPages() {
  const list = $("page-list");
  const n = state.pages.length;
  $("pages-title").textContent = n ? `Pages (${n})` : "Pages";
  for (const id of ["btn-pdf", "btn-jpg", "btn-share-pdf", "btn-share-jpg"]) /** @type {HTMLButtonElement} */ (el(id)).disabled = n === 0;
  if (!n) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "No pages yet. Add one from the camera or from images.";
    list.replaceChildren(li);
    return;
  }
  list.replaceChildren(...state.pages.map((p, i) => {
    const li = document.createElement("li");
    li.dataset.pageId = String(p.id);
    const fig = document.createElement("div");
    fig.className = "page-thumb";
    if (!thumbs.has(p.id)) updateThumb(p);
    const t = /** @type {HTMLCanvasElement} */ (thumbs.get(p.id));
    t.setAttribute("role", "img");
    t.setAttribute("aria-label", `Page ${i + 1}`);
    fig.append(t);
    const info = document.createElement("div");
    info.className = "page-info";
    const title = document.createElement("strong");
    title.textContent = `Page ${i + 1}`;
    const meta = document.createElement("span");
    meta.className = "meta";
    const size = p.size === "auto" ? "Auto size" : PAPER[p.size].label;
    meta.textContent = `${size} · ${FILTERS.find((f) => f.id === p.filter)?.label}${p.rotation ? ` · rotated ${p.rotation * 90}°` : ""}`;
    info.append(title, meta);
    if (!p.detected) {
      const w = document.createElement("span");
      w.className = "warn";
      w.textContent = " Page edges not found; check the corners.";
      info.append(document.createElement("br"), w);
    }
    const buttons = document.createElement("div");
    buttons.className = "page-buttons";
    /** @param {string} text @param {string} label @param {string} action @param {boolean} [disabled] */
    const btn = (text, label, action, disabled = false) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn small";
      b.textContent = text;
      b.setAttribute("aria-label", label);
      b.dataset.action = action;
      b.disabled = disabled;
      return b;
    };
    buttons.append(
      btn("Edit", `Edit page ${i + 1}`, "edit"),
      btn("Up", `Move page ${i + 1} up`, "up", i === 0),
      btn("Down", `Move page ${i + 1} down`, "down", i === n - 1),
      btn("Rotate", `Rotate page ${i + 1} right`, "rotate"),
      btn("Delete", `Delete page ${i + 1}`, "delete"),
    );
    info.append(buttons);
    li.append(fig, info);
    return li;
  }));
}

$("page-list").addEventListener("click", (e) => {
  const b = /** @type {HTMLElement} */ (e.target).closest("button");
  const li = b?.closest("li");
  if (!b || !li) return;
  const i = state.pages.findIndex((p) => String(p.id) === li.dataset.pageId);
  const p = state.pages[i];
  if (!p) return;
  const action = b.dataset.action;
  if (action === "edit") return openEdit(p);
  if (action === "up" || action === "down") {
    state.pages = movePage(state.pages, i, action === "up" ? -1 : 1);
    renderPages();
    const to = state.pages.indexOf(p);
    $("pages-status").textContent = `Page moved to position ${to + 1}.`;
    focusAction(p, action, to);
  } else if (action === "rotate") {
    p.rotation = rotate(p.rotation, 1);
    updateThumb(p);
    renderPages();
    $("pages-status").textContent = `Page ${i + 1} rotated.`;
    focusAction(p, "rotate", i);
  } else if (action === "delete") {
    state.pages.splice(i, 1);
    state.lastDeleted = { page: p, index: i };
    renderPages();
    const status = $("pages-status");
    status.textContent = `Page ${i + 1} deleted. `;
    const undo = document.createElement("button");
    undo.type = "button";
    undo.className = "btn small quiet";
    undo.id = "btn-undo";
    undo.textContent = "Undo";
    undo.addEventListener("click", () => {
      const d = state.lastDeleted;
      if (!d) return;
      state.pages.splice(Math.min(d.index, state.pages.length), 0, d.page);
      state.lastDeleted = null;
      renderPages();
      $("pages-status").textContent = `Page ${d.index + 1} restored.`;
    });
    status.append(undo);
    undo.focus();
  }
});

/** Keep focus on the same control after the list re-renders. @param {Page} p @param {string} action @param {number} index */
function focusAction(p, action, index) {
  const li = $("page-list").querySelector(`li[data-page-id="${p.id}"]`);
  const b = /** @type {HTMLButtonElement | null | undefined} */ (li?.querySelector(`button[data-action="${action}"]`));
  if (b && !b.disabled) b.focus();
  else /** @type {HTMLButtonElement | null | undefined} */ (li?.querySelector('button[data-action="edit"]'))?.focus();
  void index;
}

$("btn-add-camera").addEventListener("click", () => openCamera());

// ---------------------------------------------------------------- export

const canShareFiles = (() => {
  try {
    return typeof navigator.canShare === "function" && navigator.canShare({ files: [new File([new Uint8Array(1)], "x.pdf", { type: "application/pdf" })] });
  } catch {
    return false;
  }
})();
$("btn-share-pdf").hidden = !canShareFiles;
$("btn-share-jpg").hidden = !canShareFiles;

const quality = () => Number(/** @type {HTMLSelectElement} */ (el("quality-pick")).value);

/**
 * Every page at full size as a JPEG, one at a time to keep memory low.
 * @returns {Promise<{ blob: Blob, width: number, height: number, page: Page }[]>}
 */
async function renderAll() {
  const out = [];
  const q = quality();
  for (let i = 0; i < state.pages.length; i++) {
    $("export-status").textContent = `Preparing page ${i + 1} of ${state.pages.length}…`;
    await breathe();
    const p = state.pages[i];
    const canvas = toCanvas(finish(flatten(p, MAX_LONG_SIDE), p));
    out.push({ blob: await toJpeg(canvas, q), width: canvas.width, height: canvas.height, page: p });
    canvas.width = canvas.height = 0; // free it now
  }
  return out;
}

async function makePdf() {
  const jpegs = await renderAll();
  const pages = [];
  for (const j of jpegs) {
    const size = pdfPageSize(j.page.size, j.width, j.height);
    pages.push({ jpeg: new Uint8Array(await j.blob.arrayBuffer()), width: size.width, height: size.height });
  }
  const bytes = buildPdf(pages, { title: "Scan" });
  return new File([bytes], exportName(new Date(), "pdf"), { type: "application/pdf" });
}

async function makeJpegs() {
  const jpegs = await renderAll();
  const now = new Date();
  return jpegs.map((j, i) => new File([j.blob], exportName(now, "jpg", i, jpegs.length), { type: "image/jpeg" }));
}

/** @param {File} f */
function download(f) {
  const url = URL.createObjectURL(f);
  const a = document.createElement("a");
  a.href = url;
  a.download = f.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** @param {() => Promise<void>} job */
async function exporting(job) {
  const buttons = ["btn-pdf", "btn-jpg", "btn-share-pdf", "btn-share-jpg"].map((id) => /** @type {HTMLButtonElement} */ (el(id)));
  buttons.forEach((b) => (b.disabled = true));
  $("export-error").hidden = true;
  try {
    await job();
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      $("export-status").textContent = "Sharing cancelled.";
    } else {
      $("export-status").textContent = "";
      $("export-error").textContent = `Couldn't finish: ${err instanceof Error ? err.message : String(err)}`;
      $("export-error").hidden = false;
    }
  } finally {
    buttons.forEach((b) => (b.disabled = state.pages.length === 0));
  }
}

/** @param {number} bytes */
const sizeText = (bytes) => (bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);

$("btn-pdf").addEventListener("click", () => exporting(async () => {
  const f = await makePdf();
  download(f);
  $("export-status").textContent = `Saved ${f.name} (${state.pages.length} page${state.pages.length === 1 ? "" : "s"}, ${sizeText(f.size)}).`;
}));
$("btn-jpg").addEventListener("click", () => exporting(async () => {
  const files = await makeJpegs();
  for (const f of files) {
    download(f);
    await new Promise((r) => setTimeout(r, 250)); // browsers drop rapid-fire downloads
  }
  $("export-status").textContent = `Saved ${files.length} JPEG image${files.length === 1 ? "" : "s"}.`;
}));
$("btn-share-pdf").addEventListener("click", () => exporting(async () => {
  const f = await makePdf();
  $("export-status").textContent = "";
  await navigator.share({ files: [f], title: f.name });
  $("export-status").textContent = "Shared.";
}));
$("btn-share-jpg").addEventListener("click", () => exporting(async () => {
  const files = await makeJpegs();
  $("export-status").textContent = "";
  await navigator.share({ files, title: "Scan" });
  $("export-status").textContent = "Shared.";
}));

// ---------------------------------------------------------------- start over

$("btn-start-over").addEventListener("click", () => {
  const n = state.pages.length;
  $("confirm-text").textContent = n ? `Discard all ${n} page${n === 1 ? "" : "s"}? This can't be undone.` : "Start over?";
  $("confirm-start-over").hidden = false;
  el("btn-keep").focus();
});
$("btn-keep").addEventListener("click", () => {
  $("confirm-start-over").hidden = true;
  el("btn-start-over").focus();
});
$("btn-discard").addEventListener("click", () => startOver());

function startOver() {
  for (const p of state.pages) {
    if (p.source instanceof ImageBitmap) p.source.close();
    else p.source.width = p.source.height = 0;
  }
  state.pages = [];
  state.draft = null;
  state.editing = null;
  state.lastDeleted = null;
  flatCache.clear();
  thumbs.clear();
  $("confirm-start-over").hidden = true;
  $("export-status").textContent = "";
  $("pages-status").textContent = "";
  /** @type {HTMLCanvasElement} */ (editCanvas).width = 0;
  show("start");
  el("btn-camera").focus();
}

// ---------------------------------------------------------------- offline and debug

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

if (new URLSearchParams(location.search).has("debug")) {
  /** @type {any} */ (window).__vellum = { state, editor, makePdf, makeJpegs, addFiles, openPages };
}
