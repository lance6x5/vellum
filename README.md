<!-- Vellum · © 2026 Silverlight DevTech. All rights reserved. -->
# Vellum

A private document scanner that runs entirely on your device. Take a photo of a page (or add images you already have), and Vellum finds the page's four corners, flattens it, and cleans it up into a readable scan. Save the pages as one PDF or as JPEG images, or share them.

- **Private.** Images stay in the browser tab's memory. Nothing is uploaded, there's no account and no watermark. "Start over" (or closing the tab) discards everything. The app makes no network requests except to load its own files.
- **Automatic page detection** with four draggable corner handles to correct it. Handles work with a mouse, touch or pen, and with the keyboard (Tab to a corner, arrow keys to move it, Shift for bigger steps). A magnifier shows what's under your finger.
- **Perspective correction** to a flat page: Auto (proportions measured from the corners), Letter or A4.
- **Enhance:** Original, Grayscale, or Clean black & white (adaptive threshold that keeps text crisp under uneven light), plus brightness and contrast.
- **Pages:** add from the camera or from images, reorder, rotate, delete (with undo).
- **Export:** a multi-page PDF (written by the app itself, JPEGs embedded as-is) or one JPEG per page. On phones and browsers that support sharing files, a Share button sends them straight to another app.
- Works offline after the first visit. Works on phones and computers.

## Use it

**Online:** https://lance6x5.github.io/vellum/ (still entirely on your device: the site only delivers the app's files).

**On this computer:** double-click `start.cmd` (Windows) or `start.command` (Mac), or run:

```
node scripts/serve.mjs --open
```

That serves the folder at http://localhost:5181/ and opens it. Node.js 22 or later is needed; on Windows without Node, `start.cmd` falls back to a small PowerShell server (`scripts/serve.ps1`). Opening `index.html` straight from the folder doesn't work, because browsers block modules on `file://`.

**On a phone over Wi-Fi:** the camera needs HTTPS. Run `node scripts/make-cert.mjs` once (it uses the openssl that ships with Git for Windows), then `node scripts/serve.mjs --https`, and open one of the addresses it prints. Or use the online version.

To try it from a sub-folder the way GitHub Pages serves it: `node scripts/serve.mjs --base=vellum` and open http://localhost:5181/vellum/.

## How it works

| Step | File |
|---|---|
| Find the page: downscale, grayscale, blur; candidate regions from an Otsu threshold (light page or dark card) and from areas enclosed by Sobel edges; convex hull reduced to the four corners that keep the most area; corners sharpened by fitting a line to each side | `src/scan/detect.js` |
| Corner order, hull, homography (8×8 solve), inverse | `src/scan/geometry.js` |
| Flatten with bilinear sampling; rotate | `src/scan/warp.js` |
| Output size from the corners or the paper size | `src/scan/page-size.js` |
| Filters: tone curve, luma, Bradley adaptive threshold | `src/scan/filters.js` |
| Multi-page PDF writer (DCTDecode) | `src/export/pdf.js` |
| Corner editor, camera, canvas glue | `src/ui/` |
| Screens and wiring | `src/app/main.js` |

No npm packages, no build step, no CDN: plain ES modules with `// @ts-check` and JSDoc types. Scripts and tests use Node built-ins only.

## Test

```
node --test "tests/unit/*.test.js"   # pure logic: geometry, detection, warp, filters, PDF, project rules
node scripts/typecheck.mjs           # type check with the TypeScript inside VS Code (no npm)
node scripts/test-browser.mjs        # headless Chrome or Edge: scan flow, fake camera, accessibility, offline
```

Or `npm test`, `npm run typecheck` and `npm run test:browser` (npm only runs the scripts; nothing is installed). The browser tests serve the project from `/vellum/`, like GitHub Pages, and fail on any 404 or request outside the app. Set `CHROME_PATH` to choose a browser.

## Publish

The folder is ready for GitHub Pages as it is: every URL is relative, `.nojekyll` turns off Jekyll, and the service worker caches by relative paths. When the app's files change, bump `VERSION` in `sw.js` together with the version in `package.json`, `src/app/version.js` and `CHANGELOG.md` (the unit tests check they match).

## License

© 2026 Silverlight DevTech. All rights reserved. See [LICENSE](LICENSE).
