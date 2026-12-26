import { describe, expect, it } from 'vitest';

import {
  boundsOf,
  dedupeRing,
  distanceToSegmentSq,
  orient,
  signedArea,
  simplifyPolyline,
  simplifyRing,
} from '../../src/core/geometry';
import type { Ring, Vec2 } from '../../src/core/types';

const square: Ring = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
];

describe('signedArea', () => {
  it('is positive for counter-clockwise rings and negative for clockwise', () => {
    expect(signedArea(square)).toBe(100);
    expect(signedArea([...square].reverse())).toBe(-100);
  });

  it('is zero for degenerate rings', () => {
    expect(signedArea([])).toBe(0);
    expect(
      signedArea([
        [0, 0],
        [5, 5],
      ]),
    ).toBe(0);
  });
});

describe('orient', () => {
  it('returns the ring unchanged when it already has the requested winding', () => {
    expect(orient(square, true)).toBe(square);
  });

  it('reverses the ring when needed', () => {
    expect(signedArea(orient(square, false))).toBeLessThan(0);
  });
});

describe('boundsOf', () => {
  it('finds the extent of a point set', () => {
    expect(
      boundsOf([
        [3, -2],
        [-1, 7],
        [4, 0],
      ]),
    ).toEqual({ xMin: -1, yMin: -2, xMax: 4, yMax: 7 });
  });

  it('returns null for no points', () => {
    expect(boundsOf([])).toBeNull();
  });
});

describe('distanceToSegmentSq', () => {
  it('measures perpendicular distance inside the segment', () => {
    expect(distanceToSegmentSq([5, 3], [0, 0], [10, 0])).toBe(9);
  });

  it('measures to the nearest endpoint outside the segment', () => {
    expect(distanceToSegmentSq([13, 4], [0, 0], [10, 0])).toBe(25);
  });

  it('handles zero-length segments', () => {
    expect(distanceToSegmentSq([3, 4], [0, 0], [0, 0])).toBe(25);
  });
});

describe('simplifyPolyline', () => {
  it('removes collinear points', () => {
    const pts: Vec2[] = Array.from({ length: 11 }, (_, i) => [i, 0]);
    expect(simplifyPolyline(pts, 0.1)).toEqual([
      [0, 0],
      [10, 0],
    ]);
  });

  it('keeps points that deviate more than the tolerance', () => {
    const pts: Vec2[] = [
      [0, 0],
      [5, 4],
      [10, 0],
    ];
    expect(simplifyPolyline(pts, 1)).toEqual(pts);
    expect(simplifyPolyline(pts, 5)).toEqual([
      [0, 0],
      [10, 0],
    ]);
  });

  it('handles very long inputs without recursion', () => {
    const pts: Vec2[] = Array.from({ length: 200_000 }, (_, i) => [i, Math.sin(i / 50) * 100]);
    expect(simplifyPolyline(pts, 0.5).length).toBeLessThan(pts.length / 10);
  });
});

describe('simplifyRing', () => {
  it('keeps the corners of a densely sampled square', () => {
    const dense: Vec2[] = [];
    for (let i = 0; i < 10; i++) dense.push([i, 0]);
    for (let i = 0; i < 10; i++) dense.push([10, i]);
    for (let i = 10; i > 0; i--) dense.push([i, 10]);
    for (let i = 10; i > 0; i--) dense.push([0, i]);
    const simplified = simplifyRing(dense, 0.1);
    expect(simplified).toHaveLength(4);
    expect(Math.abs(signedArea(simplified))).toBeCloseTo(100);
  });
});

describe('dedupeRing', () => {
  it('drops repeated points and a repeated closing point', () => {
    expect(
      dedupeRing([
        [0, 0],
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ]),
    ).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
    ]);
  });
});
