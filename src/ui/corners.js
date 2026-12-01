/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// The corner editor: the photo fitted into the stage, the page outline, and
// four handles you can drag (mouse, touch, pen) or move with the arrow keys.
// A loupe shows the area under your finger while dragging.
import { isConvex } from "../scan/geometry.js";
import { ctx2d } from "./render.js";

/** @typedef {import("../scan/geometry.js").Point} Point */
/** @typedef {import("../scan/geometry.js").Quad} Quad */

const NAMES = ["Top-left", "Top-right", "Bottom-right", "Bottom-left"];
const LOUPE_ZOOM = 3;

export class CornerEditor {
  /**
   * @param {{ stage: HTMLElement, canvas: HTMLCanvasElement, svg: SVGSVGElement, poly: SVGPolygonElement,
   *   loupe: HTMLCanvasElement, status: HTMLElement, onChange?: (q: Quad) => void }} els
   */
  constructor(els) {
    this.els = els;
    /** @type {CanvasImageSource | null} */
    this.image = null;
    this.w = 1;
    this.h = 1;
    /** @type {Quad} */
    this.q = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
    this.view = { scale: 1, ox: 0, oy: 0 };
    /** @type {HTMLButtonElement[]} */
    this.handles = NAMES.map((name, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "corner";
      b.setAttribute("aria-label", `${name} corner`);
      b.setAttribute("aria-describedby", "adjust-hint");
      b.dataset.corner = String(i);
      this.bindHandle(b, i);
      els.stage.appendChild(b);
      return b;
    });
    new ResizeObserver(() => this.layout()).observe(els.stage);
  }

  /**
   * @param {CanvasImageSource} image @param {number} w @param {number} h @param {Quad} corners
   */
  setImage(image, w, h, corners) {
    this.image = image;
    this.w = w;
    this.h = h;
    this.q = /** @type {Quad} */ (corners.map((p) => ({ ...p })));
    // Fit the stage to the photo's shape (no tall empty band on phones).
    const width = this.els.stage.clientWidth || 360;
    this.els.stage.style.height = `${Math.round(Math.min(window.innerHeight * 0.64, 640, (width - 44) * (h / w) + 44))}px`;
    this.layout();
  }

  /** @param {Quad} corners */
  setCorners(corners) {
    this.q = /** @type {Quad} */ (corners.map((p) => ({ ...p })));
    this.update();
  }

  /** @returns {Quad} */
  corners() {
    return /** @type {Quad} */ (this.q.map((p) => ({ ...p })));
  }

  layout() {
    const { stage, canvas } = this.els;
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height || !this.image) return;
    const pad = 22; // room for handles at the image edge
    const scale = Math.min((r.width - 2 * pad) / this.w, (r.height - 2 * pad) / this.h);
    this.view = { scale, ox: (r.width - this.w * scale) / 2, oy: (r.height - this.h * scale) / 2 };
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    const g = ctx2d(canvas);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, r.width, r.height);
    g.imageSmoothingQuality = "high";
    g.drawImage(this.image, this.view.ox, this.view.oy, this.w * scale, this.h * scale);
    this.els.svg.setAttribute("viewBox", `0 0 ${r.width} ${r.height}`);
    this.update();
  }

  /** @param {Point} p */
  toScreen(p) {
    return { x: this.view.ox + p.x * this.view.scale, y: this.view.oy + p.y * this.view.scale };
  }

  update() {
    const pts = this.q.map((p) => this.toScreen(p));
    this.els.poly.setAttribute("points", pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" "));
    const ok = isConvex(this.q);
    this.els.svg.classList.toggle("bad", !ok);
    pts.forEach((p, i) => {
      const b = this.handles[i];
      b.style.left = `${p.x}px`;
      b.style.top = `${p.y}px`;
      const px = Math.round((this.q[i].x / this.w) * 100);
      const py = Math.round((this.q[i].y / this.h) * 100);
      b.setAttribute("aria-label", `${NAMES[i]} corner, ${px}% across, ${py}% down`);
    });
    this.els.onChange?.(this.corners());
  }

  /** @param {number} i @param {number} x @param {number} y Image coordinates. */
  move(i, x, y) {
    this.q[i] = { x: Math.min(this.w, Math.max(0, x)), y: Math.min(this.h, Math.max(0, y)) };
    this.update();
  }

  /** @param {HTMLButtonElement} b @param {number} i */
  bindHandle(b, i) {
    /** @type {{ dx: number, dy: number } | null} */
    let drag = null;
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      try {
        b.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic or already-released pointers can't be captured; dragging still works.
      }
      b.focus();
      const r = this.els.stage.getBoundingClientRect();
      const s = this.toScreen(this.q[i]);
      drag = { dx: e.clientX - r.left - s.x, dy: e.clientY - r.top - s.y };
      b.classList.add("dragging");
      this.drawLoupe(i);
    });
    b.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const r = this.els.stage.getBoundingClientRect();
      const sx = e.clientX - r.left - drag.dx;
      const sy = e.clientY - r.top - drag.dy;
      this.move(i, (sx - this.view.ox) / this.view.scale, (sy - this.view.oy) / this.view.scale);
      this.drawLoupe(i);
    });
    const end = () => {
      if (!drag) return;
      drag = null;
      b.classList.remove("dragging");
      this.els.loupe.hidden = true;
      this.announce(i);
    };
    b.addEventListener("pointerup", end);
    b.addEventListener("pointercancel", end);
    b.addEventListener("keydown", (e) => {
      const step = Math.max(1, Math.max(this.w, this.h) / 300) * (e.shiftKey ? 10 : 1);
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d) return;
      e.preventDefault();
      this.move(i, this.q[i].x + d[0] * step, this.q[i].y + d[1] * step);
      this.announce(i);
    });
  }

  /** @param {number} i */
  announce(i) {
    const label = this.handles[i].getAttribute("aria-label") ?? "";
    this.els.status.textContent = isConvex(this.q) ? label + "." : `${label}. The corners cross; drag them back into order.`;
  }

  /** Magnified view around corner i, so a finger doesn't hide it. @param {number} i */
  drawLoupe(i) {
    const { loupe } = this.els;
    if (!this.image) return;
    const p = this.q[i];
    const g = ctx2d(loupe);
    const size = loupe.width;
    // Source pixels covered: the loupe is LOUPE_ZOOM× the on-screen scale.
    const span = size / (this.view.scale * LOUPE_ZOOM);
    g.fillStyle = "#E6E8E4";
    g.fillRect(0, 0, size, size);
    g.imageSmoothingEnabled = true;
    g.drawImage(this.image, p.x - span / 2, p.y - span / 2, span, span, 0, 0, size, size);
    g.strokeStyle = "#00739F";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(size / 2, 0);
    g.lineTo(size / 2, size);
    g.moveTo(0, size / 2);
    g.lineTo(size, size / 2);
    g.stroke();
    // Keep the loupe away from the finger: opposite side from the corner.
    loupe.classList.toggle("right", this.toScreen(p).x < this.els.stage.clientWidth / 2);
    loupe.hidden = false;
  }
}
