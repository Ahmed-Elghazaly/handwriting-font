import { describe, expect, it } from 'vitest';

import { boundsOf, signedArea } from '../../src/core/geometry';
import { glyphPolygons, strokeOutline, unionRings } from '../../src/core/outline';
import { makeStroke } from '../../src/core/project';
import { MONO, cell, circle, line } from './helpers';

describe('strokeOutline', () => {
  it('turns a straight stroke into a closed ring about one pen-width wide', () => {
    const ring = strokeOutline(line(100, 0, 100, 600), MONO);
    const bounds = boundsOf(ring);
    expect(ring.length).toBeGreaterThan(8);
    expect(bounds).not.toBeNull();
    const width = (bounds?.xMax ?? 0) - (bounds?.xMin ?? 0);
    expect(width).toBeGreaterThan(MONO.weight * 0.8);
    expect(width).toBeLessThan(MONO.weight * 1.2);
    // Round caps extend past the ends by about half a pen width.
    expect(bounds?.yMax).toBeGreaterThan(600);
    expect(bounds?.yMin).toBeLessThan(0);
  });

  it('turns a single tap into a round dot', () => {
    const ring = strokeOutline(makeStroke([cell(300, 300)], false), MONO);
    const bounds = boundsOf(ring);
    expect(ring.length).toBeGreaterThan(6);
    const w = (bounds?.xMax ?? 0) - (bounds?.xMin ?? 0);
    const h = (bounds?.yMax ?? 0) - (bounds?.yMin ?? 0);
    expect(w).toBeGreaterThan(MONO.weight * 0.5);
    expect(Math.abs(w - h)).toBeLessThan(MONO.weight * 0.3);
  });

  it('returns nothing for an empty stroke', () => {
    expect(strokeOutline({ points: [], hasPressure: false }, MONO)).toEqual([]);
  });

  it('gets thicker with a heavier pen', () => {
    const area = (weight: number): number =>
      Math.abs(signedArea(strokeOutline(line(0, 0, 0, 500), { ...MONO, weight })));
    expect(area(80)).toBeGreaterThan(area(40) * 1.6);
  });
});

describe('unionRings', () => {
  it('merges crossing strokes into one polygon', () => {
    const cross = [line(0, 300, 600, 300), line(300, 0, 300, 600)].map((s) => strokeOutline(s, MONO));
    const polygons = unionRings(cross);
    expect(polygons).toHaveLength(1);
    expect(polygons[0]).toHaveLength(1); // no holes
  });

  it('keeps separate strokes as separate polygons', () => {
    const polygons = unionRings([line(0, 0, 0, 400), line(300, 0, 300, 400)].map((s) => strokeOutline(s, MONO)));
    expect(polygons).toHaveLength(2);
  });

  it('cuts a hole for a closed loop like the letter o', () => {
    const polygons = glyphPolygons([circle(300, 200, 180)], MONO);
    expect(polygons).toHaveLength(1);
    expect(polygons[0]).toHaveLength(2); // outer ring + counter
  });

  it('ignores degenerate rings', () => {
    expect(
      unionRings([
        [],
        [
          [0, 0],
          [1, 1],
        ],
      ]),
    ).toEqual([]);
  });
});
