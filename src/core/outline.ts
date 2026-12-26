/**
 * Stage 1 and 2 of the pipeline: pen strokes → ink polygons → one clean shape.
 *
 * 1. Each stroke's centre line is turned into a filled outline polygon by
 *    perfect-freehand, which models a pressure-sensitive nib.
 * 2. All of a glyph's stroke polygons are unioned into non-overlapping
 *    polygons with proper holes (think of the counter in an "o").
 *
 * The union matters: fonts *can* contain overlapping contours, but some
 * rasterisers render overlaps with seams or drop-outs, and overlapping
 * contours of opposite winding would cancel out and leave a gap. A union
 * removes the whole class of problems.
 */
import { getStroke, type StrokeOptions } from 'perfect-freehand';
import * as polygonClippingNs from 'polygon-clipping';
import type { MultiPolygon, Pair } from 'polygon-clipping';

import { cellToFont } from './metrics';
import { dedupeRing, signedArea } from './geometry';
import type { Polygon, Ring, Stroke, StyleSettings, Vec2 } from './types';

// polygon-clipping ships an ESM default export but types it as named exports.
// Normalise both shapes so this works the same under Vite, Vitest and Node.
const polygonClipping =
  (polygonClippingNs as unknown as { default?: typeof polygonClippingNs }).default ?? polygonClippingNs;

/** Coordinates are snapped to this grid before boolean operations, which keeps the sweep-line robust. */
const SNAP = 100;
const snap = (v: number): number => Math.round(v * SNAP) / SNAP;

export function strokeOptions(style: StyleSettings, hasPressure: boolean): StrokeOptions {
  return {
    size: style.weight,
    thinning: style.thinning,
    smoothing: style.smoothing,
    streamline: style.streamline,
    simulatePressure: !hasPressure,
    // Rounded caps read as a real pen. Tapers are left off so short strokes
    // (dots, commas) keep their weight.
    start: { cap: true, taper: 0 },
    end: { cap: true, taper: 0 },
    last: true,
  };
}

/** Pen-space points (font units) for a stroke, with pressure as the third value. */
export function strokeToFontPoints(stroke: Stroke): [number, number, number][] {
  return stroke.points.map((p) => {
    const [x, y] = cellToFont(p);
    return [x, y, p[2]];
  });
}

/**
 * Outline of a single stroke as a closed ring in font units.
 * A tap (one point) becomes a round dot.
 */
export function strokeOutline(stroke: Stroke, style: StyleSettings): Ring {
  let points = strokeToFontPoints(stroke);
  const first = points[0];
  if (!first) return [];
  if (points.length === 1) {
    // perfect-freehand needs some travel to draw a cap; nudge a second point.
    points = [first, [first[0] + 0.5, first[1] + 0.5, first[2]]];
  }
  const outline = getStroke(points, strokeOptions(style, stroke.hasPressure));
  return dedupeRing(outline.map(([x, y]) => [snap(x), snap(y)] as Vec2));
}

/** Union a set of rings (each a simple or self-intersecting outline) into clean polygons. */
export function unionRings(rings: readonly Ring[]): Polygon[] {
  const usable = rings.filter((r) => r.length >= 3 && Math.abs(signedArea(r)) > 1e-3);
  if (usable.length === 0) return [];
  const geoms: Pair[][][] = usable.map((ring) => [ring.map(([x, y]) => [x, y] as Pair)]);
  let merged: MultiPolygon;
  try {
    const [head, ...rest] = geoms as [Pair[][], ...Pair[][][]];
    merged = polygonClipping.union(head, ...rest);
  } catch (error) {
    // The sweep-line can, very rarely, fail on degenerate input. Fall back to
    // the raw outlines: every ring wound the same way still renders correctly
    // under the non-zero fill rule fonts use.
    console.warn('Scrawl: polygon union failed, keeping overlapping outlines', error);
    return usable.map((ring) => [ring]);
  }
  return merged.map((polygon) =>
    polygon.map((ring) => dedupeRing(ring.map(([x, y]) => [x, y] as Vec2))).filter((ring) => ring.length >= 3),
  );
}

/** Full stage 1+2: every stroke of a glyph → unioned polygons in font units. */
export function glyphPolygons(strokes: readonly Stroke[], style: StyleSettings): Polygon[] {
  return unionRings(strokes.map((stroke) => strokeOutline(stroke, style)));
}
