# Scrawl: handwriting to font

**[Open the live site](https://ahmed-elghazaly.github.io/handwriting-font/)**

Draw your letters with a finger, stylus or mouse, watch any text appear in your own handwriting as you go, and
download a real OpenType font (`.otf`) that installs on macOS, Windows and Linux and works on the web.

Everything runs in the browser. There is no server, no account and no upload.

![Scrawl on a desktop browser: the drawing pad, live preview and pen settings](docs/screenshot-desktop.png)

<p align="center"><img src="docs/screenshot-mobile.png" width="260" alt="Scrawl on a phone" /></p>

The specimen below was rendered by FreeType (not a browser) from the font Scrawl exports for its built-in sample hand:

![Specimen of the exported sample font](docs/specimen.png)

---

## Contents

- [Features](#features)
- [Quick start](#quick-start)
- [How it works: the stroke-to-glyph pipeline](#how-it-works-the-stroke-to-glyph-pipeline)
- [Architecture](#architecture)
- [Testing and verification](#testing-and-verification)
- [Design decisions](#design-decisions)
- [Accessibility, privacy and performance](#accessibility-privacy-and-performance)
- [Limitations and ideas](#limitations-and-ideas)
- [Credits and licence](#credits-and-licence)

A longer walk through the geometry, with diagrams, is in [docs/pipeline.md](docs/pipeline.md).

## Features

- **A lined drawing pad** with ascender, cap-height, x-height, baseline and descender guides, and a faint reference
  letter behind your ink. Works with mouse, touch and pressure-sensitive pens (Apple Pencil, Wacom, Surface Pen).
- **What you see is what you get.** The pad renders the exact outlines the font will contain, computed by the same
  code.
- **Live preview.** Every stroke rebuilds the font (about 150 ms for a full alphabet from scratch, about 20 ms per
  change after that) and hot-swaps it into the page through the CSS Font Loading API. Characters you have not drawn yet are
  listed, and one tap jumps to them.
- **82 characters:** A–Z, a–z, 0–9 and 20 punctuation marks. Curly quotes and dashes that phone keyboards type are
  mapped to your straight ones automatically.
- **Case fallback:** draw only capitals (or only lowercase) and still get a usable font. It can be switched off.
- **Pen and spacing controls:** pen weight, pressure effect, steadiness (jitter removal), edge smoothing, letter
  spacing and word spacing. They re-render the whole font live, because the raw strokes are kept, not the outlines.
- **Undo and redo per character**, clear, previous and next, "next empty", and keyboard shortcuts (type any
  character to jump to it; arrows; Ctrl/Cmd+Z; Delete).
- **A pipeline inspector** that shows, for the letter on the pad, each stage from raw pen samples to final font
  curves, with real point counts.
- **Exports:** `.otf` font, a ready-to-paste CSS `@font-face` rule with the font embedded, and a project file you can
  reopen later. Progress is also saved on the device automatically.
- **A complete sample hand** on first visit, so the app shows its whole value before you draw a single line.
- Light and dark themes, responsive from 360 px phones to wide desktops, reduced-motion support.

## Quick start

Requirements: **Node.js 22+** and **npm 11+** (`npx npm@11 install` works if your npm is older; npm 10 has a known
peer-dependency resolution bug with this tool chain).

```bash
npm install
npm run dev          # http://localhost:5173
```

| Command                 | What it does                                                                  |
| ----------------------- | ----------------------------------------------------------------------------- |
| `npm run dev`           | Vite dev server with hot reload                                               |
| `npm run build`         | Type-check, then build the static site into `dist/`                           |
| `npm run preview`       | Serve the production build                                                    |
| `npm run build:single`  | Build one self-contained `dist-single/index.html` for sandboxed embeds        |
| `npm test`              | Unit tests (Vitest)                                                           |
| `npm run test:coverage` | Unit tests with a coverage report                                             |
| `npm run test:e2e`      | Build, serve and drive the app in real Chromium (Playwright)                  |
| `npm run verify:font`   | Export the sample font and check it with OTS, fontTools and FreeType (Python) |
| `npm run check`         | Everything CI runs: type-check, lint, format check, unit tests                |
| `npm run make:sample`   | Regenerate the sample hand from the Hershey data (deterministic)              |

The production build is plain static files and can be hosted anywhere (GitHub Pages, Netlify, an S3 bucket). Asset
paths are relative, so it also works from a sub-folder. `npm run build:single` inlines everything into one HTML file,
for hosts that run pages in a sandboxed iframe with an opaque origin, where sibling module scripts cannot be fetched
without CORS headers.

## How it works: the stroke-to-glyph pipeline

A font glyph is a set of closed outlines. A handwritten letter is a set of pen movements. Scrawl converts one into the
other in five stages, all in [`src/core`](src/core), all pure functions with no DOM access.

```mermaid
flowchart LR
  A[Pointer events<br/>x, y, pressure] --> B[Ink outlines<br/>perfect-freehand]
  B --> C[Union<br/>polygon-clipping]
  C --> D[Simplify + fit curves<br/>RDP, quadratic B-spline]
  D --> E[Position + metrics<br/>side bearings]
  E --> F[OpenType file<br/>opentype.js]
```

**1. Capture** ([`ui/pad.ts`](src/ui/pad.ts)). Pointer Events give one code path for mouse, touch and pen.
`getCoalescedEvents()` recovers the samples the browser merges between frames, which keeps fast curves smooth on
120 Hz screens and high-rate styluses. Points are stored normalised to the square drawing cell (0..1), so a drawing
is independent of screen size, and quantised to four decimals to keep saved projects small. Only a stylus reports
real pressure; for mouse and touch the app records that fact so pressure can be simulated from speed instead.

**2. Ink outlines** ([`core/outline.ts`](src/core/outline.ts)). Each stroke's centre line is turned into a filled
polygon by [perfect-freehand](https://github.com/steveruizok/perfect-freehand), which models a round nib whose
width follows pressure (or speed). Its streamline option removes hand jitter, and smoothing softens the edge. This
runs in font units, so pen weight means the same thing on every device. A tap becomes a dot.

**3. Union** ([`core/outline.ts`](src/core/outline.ts)). A letter like "A" is three overlapping strokes. Fonts may
technically contain overlapping contours, but some rasterisers draw seams or drop-outs at overlaps, and overlapping
contours with opposite winding cancel out and leave holes. So all of a glyph's stroke polygons are unioned with
[polygon-clipping](https://github.com/mfogel/polygon-clipping), a robust sweep-line implementation, producing clean,
non-overlapping polygons with real holes (the counter of an "o"). Coordinates are snapped to a 0.01-unit grid first,
which keeps the sweep line numerically stable. If the union ever fails on degenerate input, the raw outlines are kept,
which still render correctly under the non-zero fill rule.

**4. Font curves** ([`core/contour.ts`](src/core/contour.ts)). The unioned polygons are dense, often several hundred
points per letter. Each ring is simplified with Ramer–Douglas–Peucker (tolerance 1.5 font units, invisible at any
size), split at its two most distant points so the result does not depend on where the ring starts. Then a closed
quadratic B-spline is fitted: every vertex becomes a control point and every edge midpoint an on-curve point. The
curve is tangent-continuous everywhere, stays inside the polygon's hull, and maps one-to-one onto font curves.
Rings are then wound the PostScript way (outer contours counter-clockwise, holes clockwise, y up) and rounded to
integer font units. Specks under 4 square units are dropped.

**5. Metrics and file** ([`core/glyph.ts`](src/core/glyph.ts), [`core/font.ts`](src/core/font.ts)). Vertically,
glyphs keep exactly the position they were drawn at against the guides, which is what gives consistent sizing:
a capital drawn from the baseline to the cap line is 700 units tall in the font on any device. Horizontally, the ink
is shifted so it starts one side bearing from the origin, and the advance width is the ink width (measured from the
true curve extrema, not the control points) plus a side bearing on each side. opentype.js then writes a CFF-flavoured
OpenType file with a `.notdef` glyph, a space, correct `cmap`, `hmtx`, `OS/2`, `hhea` and `name` tables, Adobe Glyph
List names, and installable embedding permissions. Quadratic curves are converted to cubics exactly on write.

### Coordinate systems

| Space | Units                           | Y axis | Used for                                 |
| ----- | ------------------------------- | ------ | ---------------------------------------- |
| Cell  | 0..1 across the square pad      | down   | Stored strokes (device independent)      |
| Font  | 1000 units per em, baseline = 0 | up     | All geometry, the font file, the pad ink |
| Pixel | CSS px × devicePixelRatio       | down   | Canvas rendering only                    |

The cell spans font y = 900 (top) to −400 (bottom). Guides: ascender 760, cap height 700, x-height 450,
baseline 0, descender −260. Line metrics in the font cover the whole cell, so nothing a user can draw is clipped.

## Architecture

```
src/
  core/            Pure TypeScript, no DOM. Unit-tested in Node.
    types.ts         Data model: strokes, projects, path commands
    metrics.ts       Units per em, cell ↔ font mapping, guides
    charset.ts       The 82 characters, glyph names, Unicode aliases
    geometry.ts      Area, winding, bounds, RDP simplification
    outline.ts       Strokes → ink polygons → union
    contour.ts       Polygons → quadratic font contours, exact bounds
    glyph.ts         Positioned glyphs, side bearings, the glyph cache
    font.ts          Font plan (coverage, fallbacks) and the OpenType build
    project.ts       Defaults, validation of untrusted JSON, serialisation
    opentype.ts      Import shim for opentype.js's ESM and UMD builds
  ui/              Browser code: thin components over the core.
    store.ts         Immutable state, actions, per-glyph undo, persistence
    pad.ts           Canvas drawing pad (Pointer Events, HiDPI, WYSIWYG)
    grid.ts          Alphabet tiles with live SVG thumbnails
    inspector.ts     The four-stage pipeline view
    preview.ts       FontFace hot-swapping
    files.ts         Downloads, CSS export, base64
    dom.ts           Tiny typed DOM helpers
  main.ts          Wiring: store → components → compiler → preview
  styles.css       All styles, light and dark
  sample/          The generated sample project (see scripts/make-sample.ts)
tests/
  unit/            Vitest unit tests for core and store
  e2e/             Playwright tests in real Chromium
scripts/
  make-sample.ts   Builds the sample hand from Hershey stroke data
  export-sample.ts Writes the sample font to dist-fonts/ for verification
  verify_font.py   Independent checks: OTS, fontTools, FreeType render
```

**Data flow.** The `Store` holds one immutable `AppState`. Actions (`addStroke`, `undo`, `setStyle`…) create a new
state and notify subscribers. `main.ts` reacts by re-rendering the parts that changed and scheduling a debounced
font build. Because state is immutable, an unchanged glyph keeps the same stroke array, so the `GlyphCache` (a
`WeakMap` keyed by that array) reuses its outline. Drawing one stroke re-traces one glyph, not 82. Changing a pen
setting changes the cache key and re-traces everything, which takes about 150 ms.

**Why there is a `core`/`ui` split.** The pipeline is the interesting part and the part most likely to have subtle
bugs, so it is kept pure: it can be tested exhaustively in Node, run in a Web Worker or on a server unchanged, and
reasoned about without the browser.

## Testing and verification

The goal was to prove the exported font is real, not just that the code runs.

1. **Unit tests** (`npm test`, 96 tests, about 90% line coverage of `core`). Geometry edge cases; winding of outer
   contours and holes; exact curve bounds; side bearings and advance widths; that position on the pad does not change
   the glyph; case fallback on and off; Unicode aliases; naming rules; rejection of malformed project files;
   reproducible builds; and a full round trip that builds the sample font and parses it back with opentype.js.
2. **Browser tests** (`npm run test:e2e`, 9 tests). They build the production bundle, serve it, and drive Chromium
   with real mouse and touch input: the sample loads and previews through a loaded `FontFace`; drawing over the sample
   asks first; mouse strokes become a glyph with undo, redo and case fallback; touch drawing works without scrolling
   the page; keyboard navigation; persistence across reloads; and the downloaded `.otf` file parses and maps every
   character. A ninth test runs the single-file build inside an `allow-scripts`-only sandboxed iframe under a strict
   content security policy, the way the hosted demo runs. The suite fails on any console error. Use `CHROMIUM_PATH=/path/to/chrome` to run against an existing
   browser instead of Playwright's download.
3. **Independent font validation** (`npm run verify:font`, needs `pip install fonttools opentype-sanitizer pillow`).
   This uses tools that share no code with the app:
   - **OTS**, the OpenType Sanitizer that Chrome and Firefox run on every web font. If OTS accepts it, browsers will.
   - **fontTools** parses every table and decompiles every CFF charstring, and checks names, metrics and embedding.
   - **FreeType** (through Pillow) renders the specimen image shown at the top of this README.

CI runs type-checking, lint, formatting, unit tests, the browser tests and the font validation on every push
(see [`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

## Design decisions

- **TypeScript, Vite and no UI framework.** The app is one screen whose heart is a canvas and a geometry pipeline.
  A framework would add weight and indirection without simplifying either. Small classes with explicit `update`
  methods, driven by one store, keep rendering predictable. The whole app is about 13 kB gzipped plus 78 kB of
  libraries (mostly opentype.js); the sample hand (54 kB) is loaded lazily, only on a first visit.
- **Store strokes, not outlines.** Keeping the raw pen input means every pen and spacing setting can be changed after
  drawing, and the pipeline can improve later without anyone redrawing.
- **Libraries where the problem is genuinely hard, code where it is not.** Pen modelling (perfect-freehand),
  polygon boolean operations (polygon-clipping) and the OpenType binary format (opentype.js) are mature, focused
  libraries. Simplification, curve fitting, winding, metrics and the UI are small enough to own and test.
- **Union instead of overlapping contours,** for the rendering reasons given in stage 3.
- **Quadratic B-spline through midpoints instead of least-squares curve fitting.** It is exact to the simplified
  polygon, cannot overshoot, needs no iteration and is trivially smooth. With a 1.5-unit simplification tolerance the
  output is visually identical to the ink at a fraction of the points.
- **Guides fix the vertical metrics; no auto-scaling.** Automatically normalising each letter's height would
  destroy the relationship between capitals and lowercase that makes handwriting look like handwriting. The guides let
  people be consistent instead.
- **OTF (CFF) output.** It is what opentype.js writes losslessly, and it installs everywhere. TrueType and WOFF2 would
  need a second encoder (see ideas below).
- **Untrusted input is validated.** Saved projects and opened files go through `parseProject`, which checks every
  field, clamps ranges and caps sizes, so a corrupted file shows a readable error instead of breaking the geometry.
- **No `<form>` submission anywhere.** Dialog and export buttons are plain buttons with click handlers, because
  sandboxed frames without `allow-forms` silently block form submission, including `<form method="dialog">`. The
  single-file build is tested inside an `allow-scripts`-only sandbox under a strict content security policy.
- **Two download paths.** Normal pages use an `<a download>` link. When embedded in a sandboxed claude.ai artifact,
  pages cannot start downloads themselves, so `ui/files.ts` uses the host's `downloads` capability, which asks the
  viewer to confirm.

## Accessibility, privacy and performance

- Every control is a real `<button>`, `<input>` or `<label>`, with visible focus rings and 44 px touch targets. The
  pad has a live text description; tiles announce their state ("Capital A, drawn"); status changes are announced.
- Fully keyboard operable for everything except drawing itself.
- `prefers-reduced-motion` turns off transitions. Colours meet WCAG AA contrast in both themes.
- No network requests besides Google Fonts for the interface typeface; no analytics. Drawings stay in
  `localStorage` on the device.
- Canvas rendering is batched with `requestAnimationFrame`, per-stroke outlines are cached as `Path2D` objects, and
  the pad's backing store follows `devicePixelRatio` (capped at 3) for sharp ink on every screen.

## Limitations and ideas

- **Kerning:** spacing is uniform side bearings. Automatic optical kerning from outline profiles would improve
  pairs like "To" and "AV".
- **Variation:** real handwriting rarely repeats a letter exactly. Drawing two or three versions of each letter and
  cycling them with an OpenType `calt` feature would make text look more natural.
- **More formats:** a TrueType (`glyf`) writer is easy because the outlines are already quadratic; WOFF2 needs Brotli
  and the WOFF2 table transforms (a WebAssembly build of Google's encoder would do).
- **Phones:** iOS and Android can only install fonts through apps or configuration profiles, so the `.otf` is most
  useful on a computer or on the web.
- **Character set:** Latin letters, digits and common punctuation. Accented letters could be composed from base
  letters plus drawn accents with `mark` positioning.

## Credits and licence

- [perfect-freehand](https://github.com/steveruizok/perfect-freehand) by Steve Ruiz (MIT)
- [polygon-clipping](https://github.com/mfogel/polygon-clipping) by Mike Fogel (MIT)
- [opentype.js](https://github.com/opentypejs/opentype.js) (MIT)
- The sample hand is derived from the Hershey Fonts; the required acknowledgement is in [NOTICE.md](NOTICE.md).

Scrawl is released under the [MIT licence](LICENSE). Fonts you make with it are entirely yours.
