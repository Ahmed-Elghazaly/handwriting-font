# The pipeline in depth

This document follows one letter, a lowercase "g" drawn in two strokes, from the screen to the font file, and
explains the reasoning behind each step. The code for every step is in [`src/core`](../src/core).

## 0. Where a point lives

Three coordinate spaces are involved:

```
 Cell space (stored)        Font space (geometry)          Pixel space (canvas)
 (0,0) ──────── (1,0)       y = 900  ─────────── top       (0,0) ──────── (w,0)
   │              │         y = 760  ascender                │              │
   │   y down     │         y = 700  cap height              │   y down     │
   │              │         y = 450  x-height                │              │
   │              │         y =   0  baseline                │              │
 (0,1) ──────── (1,1)       y =-260  descender             (0,h) ──────── (w,h)
                            y =-400  ─────────── bottom
```

- **Cell space** is what is saved. It is resolution independent, so a letter drawn on a phone and one drawn on a
  27-inch monitor are stored identically.
- **Font space** is where all geometry happens: 1000 units per em, y up, baseline at 0. The cell is a 1300 × 1300
  unit square from y = 900 to y = −400. The mapping is `fontX = x × 1300`, `fontY = 900 − y × 1300`
  ([`metrics.ts`](../src/core/metrics.ts)).
- **Pixel space** is only used to paint the canvas. The pad converts font space with a single canvas transform,
  `setTransform(s, 0, 0, −s, 0, 900·s)`, so the pad and the font can never disagree.

## 1. Capturing the pen

Pointer Events unify mouse, touch and stylus. Three details matter:

- `setPointerCapture` keeps the stroke alive if the pen leaves the canvas mid-stroke.
- `getCoalescedEvents()` returns every sample the hardware produced since the last event. Browsers deliver at most
  one `pointermove` per frame, but an Apple Pencil reports 240 per second. Without coalesced events, fast curves turn
  into polygons.
- `touch-action: none` on the canvas stops the page from scrolling or zooming while drawing.

Mice and fingers report a constant pressure of 0.5, so `hasPressure` is recorded per stroke. Strokes without real
pressure ask perfect-freehand to simulate it from velocity: fast movement thins the line, as with a real pen.

Our "g": 346 samples in 2 strokes.

## 2. From centre line to ink

perfect-freehand walks the points, smooths them towards a running average (`streamline`), computes a radius at
each point from pressure (`thinning` controls how much) and offsets left and right by that radius. It closes the
shape with round caps. The output is a polygon outline of the ink.

Each stroke is outlined separately. Our "g" now has 2 overlapping outlines with 164 points.

## 3. Union

The bowl and the tail of the "g" overlap. If both outlines went into the font as-is:

- With matching winding, the non-zero fill rule fills the overlap once, which is correct, but some rasterisers
  (notably older ones, and some when anti-aliasing) leave visible seams where two contours meet.
- With opposite winding (which happens whenever the user draws one stroke clockwise and the other anti-clockwise,
  and perfect-freehand's outline direction follows the stroke direction), the overlap cancels and leaves a hole.

A boolean union removes both problems and also produces correct holes: the inside of the bowl becomes a separate
ring inside the outer ring. polygon-clipping's sweep-line algorithm handles self-intersecting input (a fast loop can
make a stroke outline cross itself), and snapping to a 0.01-unit grid first avoids the floating-point near-misses that
make boolean operations fragile.

Our "g": 1 shape with 1 hole, 142 points.

## 4. Simplify, fit and wind

**Simplification.** Ramer–Douglas–Peucker keeps a point only if removing it would move the outline by more than the
tolerance (1.5 units, which is 0.03 mm at 16 pt). It is implemented iteratively with an explicit stack, so very long
rings cannot overflow the call stack. RDP is defined for open polylines; for a closed ring we split at the start
point and the point farthest from it, simplify both halves and join them, which makes the result independent of
where the ring happens to start.

**Curve fitting.** For the simplified ring P₀ … Pₙ₋₁ we emit:

```
M  mid(Pₙ₋₁, P₀)
Q  P₀,  mid(P₀, P₁)
Q  P₁,  mid(P₁, P₂)
…
Q  Pₙ₋₁, mid(Pₙ₋₁, P₀)
Z
```

This is a uniform quadratic B-spline. At every on-curve midpoint the incoming and outgoing tangents are both along the
polygon edge, so the curve is G1-continuous: no kinks anywhere. Every curve stays inside the triangle of its control
point and two midpoints, so it can never overshoot the ink.

**Winding.** CFF (PostScript) outlines use counter-clockwise outer contours and clockwise holes in a y-up system.
We do not trust the boolean library's output order: the signed area (shoelace formula) of every ring is computed and
the ring reversed when needed.

**Rounding.** Coordinates are rounded to integers. Font units are integers in TrueType and conventionally in CFF;
1 unit is far below visibility.

Our "g": 76 quadratic curves, 46% fewer points than the union.

## 5. Placing the glyph

The vertical position is kept as drawn. The horizontal position is normalised:

```
             side bearing        ink width         side bearing
   origin ├──────────────┤▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓├──────────────┤ advance
```

Ink width is measured from the exact curve extrema. For a quadratic segment from p₀ via control p₁ to p₂, the
extremum on each axis is at t = (p₀ − p₁) / (p₀ − 2p₁ + p₂) when 0 < t < 1. Using control points instead would
overstate the width of every round letter and make spacing uneven.

## 6. Writing the font

[`font.ts`](../src/core/font.ts) first makes a **plan**: which characters are drawn, which borrow the other case
(with fallback on, a missing "a" maps to the "A" glyph through an extra code point, so no outline is duplicated),
and which are missing. The same plan drives the UI's coverage display, so the screen and the file cannot disagree.

Then it assembles the glyph list: `.notdef` (an empty box, required at index 0), `space` (also mapped to U+00A0
no-break space), and one glyph per drawn character with its Adobe Glyph List name and every code point it serves,
including aliases like U+2019 (’) for the apostrophe. opentype.js writes the tables. Names are sanitised to
printable ASCII (31 characters for the family, a space-free PostScript name), the weight class is 400 Regular and the
embedding type is installable.

## 7. Proving it works

Three independent consumers read the result:

| Consumer           | Where                          | What it proves                                 |
| ------------------ | ------------------------------ | ---------------------------------------------- |
| Chrome's OTS       | live preview, `verify_font.py` | Browsers accept the file                       |
| opentype.js parser | unit and browser tests         | Tables, cmap, names, advances round-trip       |
| fontTools          | `verify_font.py`               | Every table and CFF charstring is well formed  |
| FreeType           | `verify_font.py`               | Desktop rasterisers render it (specimen image) |
