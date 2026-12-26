/**
 * Stage 3 of the pipeline: polygons → smooth font contours.
 *
 * The unioned polygons are dense (hundreds of points per letter). We
 *
 *  1. simplify each ring with Ramer–Douglas–Peucker to drop points that do
 *     not change the shape by more than a fraction of a font unit, then
 *  2. fit a closed quadratic B-spline through the remaining points: every
 *     vertex becomes a control point and every edge midpoint an on-curve
 *     point. The curve is tangent-continuous everywhere, stays inside the
 *     polygon's convex hull, and maps 1:1 onto the quadratic curves that
 *     TrueType and our CFF writer understand.
 *  3. wind rings the way PostScript/CFF fonts expect: outer contours
 *     counter-clockwise, holes clockwise (y-up), then round to integers.
 */
import { boundsOf, midpoint, orient, signedArea, simplifyRing } from './geometry';
import type { Bounds, PathCommand, Polygon, Ring, Vec2 } from './types';

/** Maximum deviation, in font units, that simplification may introduce. */
export const SIMPLIFY_TOLERANCE = 1.5;

/** Rings smaller than this many square units are specks; drop them. */
const MIN_RING_AREA = 4;

const round = (v: number): number => Math.round(v);

/** Convert one ring into a closed quadratic spline. */
export function ringToCommands(ring: Ring): PathCommand[] {
  const n = ring.length;
  if (n < 3) return [];
  const commands: PathCommand[] = [];
  const startPoint = midpoint(ring[n - 1] as Vec2, ring[0] as Vec2);
  commands.push({ type: 'M', x: round(startPoint[0]), y: round(startPoint[1]) });
  for (let i = 0; i < n; i++) {
    const control = ring[i] as Vec2;
    const end = midpoint(control, ring[(i + 1) % n] as Vec2);
    commands.push({ type: 'Q', x1: round(control[0]), y1: round(control[1]), x: round(end[0]), y: round(end[1]) });
  }
  commands.push({ type: 'Z' });
  return commands;
}

/**
 * Turn unioned polygons into font path commands.
 * Each polygon is `[outer, ...holes]`; winding is enforced explicitly rather
 * than trusted from the boolean library.
 */
export function polygonsToCommands(polygons: readonly Polygon[], tolerance = SIMPLIFY_TOLERANCE): PathCommand[] {
  const commands: PathCommand[] = [];
  for (const polygon of polygons) {
    polygon.forEach((ring, index) => {
      const simplified = simplifyRing(ring, tolerance);
      if (simplified.length < 3 || Math.abs(signedArea(simplified)) < MIN_RING_AREA) return;
      const isOuter = index === 0;
      commands.push(...ringToCommands(orient(simplified, isOuter)));
    });
  }
  return commands;
}

/**
 * Tight bounds of the actual curves (not their control hull): for each
 * quadratic segment we also include its extremum along each axis, found where
 * the derivative is zero.
 */
export function commandsBounds(commands: readonly PathCommand[]): Bounds | null {
  const points: Vec2[] = [];
  let current: Vec2 | null = null;
  for (const c of commands) {
    if (c.type === 'Z') continue;
    if (c.type === 'Q' && current) {
      for (const axis of [0, 1] as const) {
        const p0 = current[axis];
        const p1 = axis === 0 ? c.x1 : c.y1;
        const p2 = axis === 0 ? c.x : c.y;
        const denominator = p0 - 2 * p1 + p2;
        if (denominator === 0) continue;
        const t = (p0 - p1) / denominator;
        if (t <= 0 || t >= 1) continue;
        const mt = 1 - t;
        const q = (a: number, b: number, d: number): number => mt * mt * a + 2 * mt * t * b + t * t * d;
        points.push([q(current[0], c.x1, c.x), q(current[1], c.y1, c.y)]);
      }
    }
    current = [c.x, c.y];
    points.push(current);
  }
  return boundsOf(points);
}

export function translateCommands(commands: readonly PathCommand[], dx: number, dy = 0): PathCommand[] {
  return commands.map((c) => {
    switch (c.type) {
      case 'Z':
        return c;
      case 'Q':
        return { type: 'Q', x1: c.x1 + dx, y1: c.y1 + dy, x: c.x + dx, y: c.y + dy };
      default:
        return { type: c.type, x: c.x + dx, y: c.y + dy };
    }
  });
}

/**
 * SVG path data for previews. Font space is y-up and SVG is y-down, so `y`
 * is negated; render inside a viewBox whose y range is negated to match.
 */
export function commandsToSvgPath(commands: readonly PathCommand[]): string {
  return commands
    .map((c) => {
      switch (c.type) {
        case 'M':
        case 'L':
          return `${c.type}${c.x} ${-c.y}`;
        case 'Q':
          return `Q${c.x1} ${-c.y1} ${c.x} ${-c.y}`;
        case 'Z':
          return 'Z';
      }
    })
    .join('');
}
