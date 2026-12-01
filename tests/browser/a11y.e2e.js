/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// Injected into index.html?debug=1 at a phone-sized viewport. On every
// screen: each visible control has an accessible name and a touch target of
// at least 44 × 44 px, and nothing scrolls sideways.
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
  const app = await waitFor(() => window.__vellum);
  if (!app) return [{ name: "app loaded with debug hooks", ok: false }];

  const name = (e) => {
    const aria = e.getAttribute("aria-label");
    if (aria) return aria.trim();
    const by = e.getAttribute("aria-labelledby");
    if (by) return by.split(/\s+/).map((id) => $(id)?.textContent ?? "").join(" ").trim();
    if (e.labels && e.labels.length) return [...e.labels].map((l) => l.textContent).join(" ").trim();
    return (e.textContent ?? "").trim();
  };
  const shown = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden";
  };
  const audit = (screen) => {
    const root = $(`screen-${screen}`);
    const controls = [...root.querySelectorAll("button, input, select, a[href]")];
    const unnamed = [];
    const small = [];
    for (const c of controls) {
      // File inputs and radios/checkboxes are hidden or small inside a big label.
      const target = c.matches('input[type="file"], input[type="radio"], input[type="checkbox"]') ? c.closest("label") : c;
      if (!target || !shown(target)) continue;
      if (!name(c)) unnamed.push(c.outerHTML.slice(0, 80));
      const r = target.getBoundingClientRect();
      if (r.width < 44 - 0.5 || r.height < 44 - 0.5) small.push(`${name(c) || c.id} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    check(`${screen}: every control has a name`, unnamed.length === 0, unnamed.join(" | "));
    check(`${screen}: touch targets are at least 44 px`, small.length === 0, small.join(" | "));
    check(`${screen}: no sideways scrolling`, document.documentElement.scrollWidth <= innerWidth, `${document.documentElement.scrollWidth} > ${innerWidth}`);
  };

  audit("start");
  const c = document.createElement("canvas");
  c.width = 900;
  c.height = 1200;
  const g = c.getContext("2d");
  g.fillStyle = "#333";
  g.fillRect(0, 0, 900, 1200);
  g.fillStyle = "#eee";
  g.fillRect(120, 140, 640, 900);
  const blob = await new Promise((r) => c.toBlob(r, "image/png"));
  const dt = new DataTransfer();
  dt.items.add(new File([blob], "a.png", { type: "image/png" }));
  $("file-upload").files = dt.files;
  $("file-upload").dispatchEvent(new Event("change"));
  await waitFor(() => !$("screen-adjust").hidden);
  await sleep(100);
  audit("adjust");
  check("adjust: focus moves to the screen heading", document.activeElement === $("adjust-title"));
  $("btn-adjust-ok").click();
  await waitFor(() => !$("screen-edit").hidden);
  audit("edit");
  $("btn-edit-done").click();
  await waitFor(() => !$("screen-pages").hidden);
  audit("pages");
  $("btn-start-over").click();
  audit("pages");
  $("btn-discard").click();
  return results;
})();
