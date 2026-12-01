/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// Injected into index.html?debug=1 by scripts/test-browser.mjs, with
// Chrome's fake camera (two devices). Start the camera, pick a camera, take
// a photo, save it, and finish on the page list.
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

  $("btn-camera").click();
  check("camera screen opens", await waitFor(() => !$("screen-camera").hidden));
  check("video plays", await waitFor(() => $("video").videoWidth > 0), $("camera-problem-text").textContent);
  check("shutter is enabled", await waitFor(() => !$("btn-shutter").disabled));
  check("camera picker shows with two cameras", await waitFor(() => !$("camera-pick-wrap").hidden && $("camera-pick").options.length === 2), $("camera-pick").options.length);
  await sleep(1000); // let live detection run a few times without errors
  $("btn-shutter").click();
  check("taking a photo opens the corners screen", await waitFor(() => !$("screen-adjust").hidden));
  check("the camera is off while adjusting", !$("video").srcObject);
  check("the save button reads Save page", $("btn-adjust-ok").textContent === "Save page");
  $("btn-adjust-ok").click();
  check("saving returns to the camera for the next page", await waitFor(() => !$("screen-camera").hidden && $("video").videoWidth > 0));
  check("the page count shows", /1 page/.test($("camera-count").textContent), $("camera-count").textContent);
  $("btn-camera-close").click();
  check("done shows the page list with the page", await waitFor(() => !$("screen-pages").hidden && $("page-list").children.length === 1));
  check("camera is stopped", !$("video").srcObject);
  $("btn-start-over").click();
  $("btn-discard").click();
  return results;
})();
