/**
 * Small, dependency-free 2D geometry helpers used by the outline pipeline.
 */
import type { Bounds, Ring, Vec2 } from './types';

/**
 * Signed area of a closed ring (shoelace formula). Positive means
 * counter-clockwise in a y-up coordinate system.
 */
export function signedArea(ring: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const [x1, y1] = ring[i] as Vec2;
    const [x2, y2] = ring[(i + 1) % n] as Vec2;
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

/** Return the ring wound in the requested direction (y-up coordinates). */
export function orient(ring: Ring, counterClockwise: boolean): Ring {
  const isCcw = signedArea(ring) > 0;
  return isCcw === counterClockwise ? ring : [...ring].reverse();
}

export function boundsOf(points: Iterable<Vec2>): Bounds | null {
  let xMin = Infinity;
  let yMin = Infinity;
  let xMax = -Infinity;
  let yMax = -Infinity;
  for (const [x, y] of points) {
    if (x < xMin) xMin = x;
    if (y < yMin) yMin = y;
    if (x > xMax) xMax = x;
    if (y > yMax) yMax = y;
  }
  return xMin === Infinity ? null : { xMin, yMin, xMax, yMax };
}

/** Squared distance from point `p` to segment `a`–`b`. */
export function distanceToSegmentSq(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lengthSq = dx * dx + dy * dy;
  let t = lengthSq === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSq;
  t = Math.max(0, Math.min(1, t));
  const ex = a[0] + t * dx - p[0];
  const ey = a[1] + t * dy - p[1];
  return ex * ex + ey * ey;
}

/** Ramer–Douglas–Peucker simplification of an open polyline (iterative, no recursion limit). */
export function simplifyPolyline(points: readonly Vec2[], tolerance: number): Vec2[] {
  if (points.length <= 2) return [...points];
  const toleranceSq = tolerance * tolerance;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop() as [number, number];
    let maxDistSq = 0;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const d = distanceToSegmentSq(points[i] as Vec2, points[first] as Vec2, points[last] as Vec2);
      if (d > maxDistSq) {
        maxDistSq = d;
        index = i;
      }
    }
    if (index !== -1 && maxDistSq > toleranceSq) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

/**
 * Simplify a closed ring. The ring is split at its two most distant points so
 * that RDP, which works on open polylines, does not depend on where the ring
 * happens to start.
 */
export function simplifyRing(ring: Ring, tolerance: number): Ring {
  if (ring.length <= 4) return [...ring];
  const start = ring[0] as Vec2;
  let far = 0;
  let farDist = -1;
  for (let i = 1; i < ring.length; i++) {
    const p = ring[i] as Vec2;
    const d = (p[0] - start[0]) ** 2 + (p[1] - start[1]) ** 2;
    if (d > farDist) {
      farDist = d;
      far = i;
    }
  }
  const firstHalf = simplifyPolyline(ring.slice(0, far + 1), tolerance);
  const secondHalf = simplifyPolyline([...ring.slice(far), start], tolerance);
  // Drop the duplicated join points: `far` ends the first half, `start` ends the second.
  const result = [...firstHalf, ...secondHalf.slice(1, -1)];
  return result.length >= 3 ? result : [...ring];
}

/** Remove consecutive points closer than `epsilon`, including across the closing edge. */
export function dedupeRing(ring: Ring, epsilon = 1e-6): Ring {
  const out: Vec2[] = [];
  for (const p of ring) {
    const prev = out[out.length - 1];
    if (!prev || Math.abs(prev[0] - p[0]) > epsilon || Math.abs(prev[1] - p[1]) > epsilon) out.push(p);
  }
  while (out.length > 1) {
    const first = out[0] as Vec2;
    const last = out[out.length - 1] as Vec2;
    if (Math.abs(first[0] - last[0]) > epsilon || Math.abs(first[1] - last[1]) > epsilon) break;
    out.pop();
  }
  return out;
}

export function midpoint(a: Vec2, b: Vec2): Vec2 {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}
