import { describe, expect, it } from 'vitest';

import { GlyphCache, buildGlyphOutline, styleKey } from '../../src/core/glyph';
import { GUIDES } from '../../src/core/metrics';
import { MONO, line } from './helpers';

describe('buildGlyphOutline', () => {
  const strokes = [line(500, 0, 500, GUIDES.capHeight)]; // an "I" drawn from baseline to cap height

  it('returns null for an empty glyph', () => {
    expect(buildGlyphOutline([], MONO)).toBeNull();
  });

  it('places the ink exactly one side bearing from the origin', () => {
    const outline = buildGlyphOutline(strokes, { ...MONO, letterSpacing: 40 });
    expect(outline?.bounds.xMin).toBeCloseTo(40, 0);
  });

  it('sets the advance to ink width plus a side bearing on each side', () => {
    const outline = buildGlyphOutline(strokes, { ...MONO, letterSpacing: 40 });
    const ink = (outline?.bounds.xMax ?? 0) - (outline?.bounds.xMin ?? 0);
    expect(outline?.advanceWidth).toBeCloseTo(ink + 80, 0);
  });

  it('keeps the vertical position drawn against the guides', () => {
    const outline = buildGlyphOutline(strokes, MONO);
    // Round caps overhang the stroke ends by half the pen width.
    expect(outline?.bounds.yMin).toBeCloseTo(-MONO.weight / 2, -1);
    expect(outline?.bounds.yMax).toBeCloseTo(GUIDES.capHeight + MONO.weight / 2, -1);
  });

  it('is independent of where on the pad the glyph was drawn horizontally', () => {
    const left = buildGlyphOutline([line(100, 0, 100, 700)], MONO);
    const right = buildGlyphOutline([line(900, 0, 900, 700)], MONO);
    expect(left?.advanceWidth).toBe(right?.advanceWidth);
    // Identical up to one font unit (stored points are quantised in cell space).
    const coords = (o: typeof left): number[] =>
      (o?.commands ?? []).flatMap((c) => (c.type === 'Z' ? [] : c.type === 'Q' ? [c.x1, c.y1, c.x, c.y] : [c.x, c.y]));
    const a = coords(left);
    const b = coords(right);
    expect(a).toHaveLength(b.length);
    a.forEach((v, i) => expect(Math.abs(v - (b[i] ?? NaN))).toBeLessThanOrEqual(1));
  });
});

describe('GlyphCache', () => {
  it('reuses outlines for the same stroke array', () => {
    const cache = new GlyphCache();
    const strokes = [line(0, 0, 0, 500)];
    const first = cache.get(strokes, MONO);
    expect(cache.get(strokes, MONO)).toBe(first);
  });

  it('rebuilds when a shape-affecting style changes', () => {
    const cache = new GlyphCache();
    const strokes = [line(0, 0, 0, 500)];
    const first = cache.get(strokes, MONO);
    const heavier = cache.get(strokes, { ...MONO, weight: 90 });
    expect(heavier).not.toBe(first);
    expect(heavier?.advanceWidth).toBeGreaterThan(first?.advanceWidth ?? 0);
  });

  it('ignores style fields that do not affect glyph shapes', () => {
    expect(styleKey(MONO)).toBe(styleKey({ ...MONO, wordSpacing: 500, caseFallback: false }));
  });
});
