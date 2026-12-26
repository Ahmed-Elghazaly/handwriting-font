/**
 * Stage 4 of the pipeline: a drawn glyph → a positioned font glyph.
 *
 * Vertical position is kept exactly as drawn against the guides (that is what
 * gives consistent sizing). Horizontally, the ink is shifted so it starts at
 * the left side bearing, and the advance width is the ink width plus a side
 * bearing on each side, which gives even, predictable spacing.
 */
import { commandsBounds, polygonsToCommands, translateCommands } from './contour';
import { glyphPolygons } from './outline';
import type { GlyphOutline, Stroke, StyleSettings } from './types';

export function buildGlyphOutline(strokes: readonly Stroke[], style: StyleSettings): GlyphOutline | null {
  if (strokes.length === 0) return null;
  const raw = polygonsToCommands(glyphPolygons(strokes, style));
  const bounds = commandsBounds(raw);
  if (!bounds) return null;
  const side = Math.round(style.letterSpacing);
  const dx = side - Math.round(bounds.xMin);
  const commands = translateCommands(raw, dx);
  return {
    commands,
    advanceWidth: Math.max(1, Math.round(bounds.xMax - bounds.xMin) + 2 * side),
    bounds: { xMin: bounds.xMin + dx, xMax: bounds.xMax + dx, yMin: bounds.yMin, yMax: bounds.yMax },
  };
}

/** The style fields that change a glyph's shape or spacing. */
export function styleKey(style: StyleSettings): string {
  return [style.weight, style.thinning, style.smoothing, style.streamline, style.letterSpacing].join('|');
}

/**
 * Memoises glyph outlines. Strokes are immutable, so the stroke array's
 * identity is a perfect cache key; a style change invalidates everything.
 * Rebuilding one glyph after each pen stroke is then cheap even with a full
 * alphabet drawn.
 */
export class GlyphCache {
  private key = '';
  private entries = new WeakMap<readonly Stroke[], GlyphOutline | null>();

  get(strokes: readonly Stroke[], style: StyleSettings): GlyphOutline | null {
    const key = styleKey(style);
    if (key !== this.key) {
      this.key = key;
      this.entries = new WeakMap();
    }
    if (this.entries.has(strokes)) return this.entries.get(strokes) ?? null;
    const outline = buildGlyphOutline(strokes, style);
    this.entries.set(strokes, outline);
    return outline;
  }
}
