<!-- Vellum · © 2026 Silverlight DevTech. All rights reserved. -->
# Design

Brief: a calm, precise scanning desk. The visual language comes from the subject: a sheet of paper, its corners, and registration marks. The page outline and its four handles get the boldness; everything else stays quiet.

## Colors (6)

| Token        | Hex       | Role |
|--------------|-----------|------|
| `--ink`      | `#14181F` | Text; translucent chrome over the camera (`rgb(20 24 31 / .72)`) |
| `--paper`    | `#F4F5F2` | Cool matte background for every non-camera screen |
| `--graphite` | `#545D69` | Secondary text and hairline rules (5.9:1 on paper) |
| `--register` | `#00739F` | The one accent, a print-registration cyan: page outline, corner handles, primary buttons (white text 5.2:1), focus ring |
| `--hold`     | `#9A5200` | Warnings (5.3:1 on paper), always with a "!" |
| `--stop`     | `#B3261E` | Errors and Discard (6.4:1 on paper), always with a "×" or a clear label |

Pages themselves sit on white (`--sheet`) with a hairline, so the scan reads as paper on the desk. Over the camera, the live outline is white with a faint cyan fill. A crossed (non-convex) outline turns `--stop` and dashed; color is never the only signal, the status line says so in words.

## Type

- System UI stack (SF Pro, Roboto, Segoe UI) for everything. Sentence case.
- System mono stack with tabular figures for numbers only: version, slider values, page counts.
- No webfonts, so nothing is fetched.

## Shape and touch

Square corners (2 px radius at most), 1 px hairline rules, and ruled rows instead of cards. Buttons are at least 48 px tall; small row buttons and the corner handles are 44 × 44 px hit areas. The focus ring is a 3 px cyan outline; corner handles show focus as a cyan halo around the dot.

## Screens

```
Start                 Camera                  Corners
┌────────────────┐    ┌────────────────┐      ┌────────────────┐
│ ⌜ ⌝ page mark  │    │ [Done]   [Cam▾]│      │ Check the      │
│ Vellum         │    │   ┌────────┐   │      │ corners        │
│ lede           │    │   │ live   │   │      │ ●──────────●   │
│ [Scan camera ] │    │   │ outline│   │      │ │  photo   │   │
│ [Add images  ] │    │   └────────┘   │      │ ●──────────●   │
│ Tips ▸         │    │ Page found.    │      │ [Find] [Whole] │
│ privacy note   │    │ 2 pages  (◉)   │      │ Size [Auto ▾]  │
│ Ag Silverlight │    └────────────────┘      │ [Cancel][Next] │
└────────────────┘                            └────────────────┘
Enhance                         Pages
┌──────────────────────────┐    ┌───────────────────────────┐
│ ┌─────────┐ Filter       │    │ Pages (3)                 │
│ │ preview │ ○ Original   │    │ ▭ Page 1  Letter · B&W    │
│ │         │ ● Clean B&W  │    │   [Edit][Up][Down][Rot][×]│
│ └─────────┘ Brightness ─ │    │ ▭ Page 2 …                │
│             Contrast   ─ │    │ Save or share             │
│ [Rotate ←][→][Corners]   │    │ [Save as PDF] [JPEGs]     │
│ [Done]                   │    │ Start over                │
└──────────────────────────┘    └───────────────────────────┘
```

## Checked against generic defaults

| Generic default | Decision |
|---|---|
| Rounded cards with shadows for the page list | Ruled rows with a thumbnail, hairline separators |
| Neon accent on black for the camera | Translucent ink chrome; cyan only on the outline and the primary action |
| Gradient hero on the start page | A drawn page with registration-mark corners, then the actions |
| Confirm dialogs (`confirm()`) | An inline confirmation under Start over, so it works with keyboards, screen readers and tests |
