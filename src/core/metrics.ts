/**
 * Vertical metrics and the mapping between the drawing cell and font units.
 *
 * The drawing cell is a square. Its top edge sits at `CELL_TOP` font units and
 * its bottom edge at `CELL_BOTTOM`, so a point's height on screen maps
 * directly onto its height in the font. This is what makes letters drawn
 * against the guides come out at a consistent size: a capital drawn from the
 * baseline to the cap-height guide is exactly `CAP_HEIGHT` units tall in the
 * font, whichever device it was drawn on.
 */
import type { CellPoint, Vec2 } from './types';

export const UNITS_PER_EM = 1000;

/** Font-space y of the top edge of the drawing cell. */
export const CELL_TOP = 900;
/** Font-space y of the bottom edge of the drawing cell. */
export const CELL_BOTTOM = -400;
/** Side length of the square cell in font units. */
export const CELL_SIZE = CELL_TOP - CELL_BOTTOM;

/** Writing guides shown on the pad, in font units (y up, baseline = 0). */
export const GUIDES = {
  ascender: 760,
  capHeight: 700,
  xHeight: 450,
  baseline: 0,
  descender: -260,
} as const;

export type GuideName = keyof typeof GUIDES;

/** Line metrics written to the font (hhea / OS/2). Cover the whole cell so nothing a user can draw is clipped. */
export const FONT_ASCENDER = CELL_TOP;
export const FONT_DESCENDER = CELL_BOTTOM;

/** Convert a cell-space point (0..1, y down) to font units (y up). */
export function cellToFont(point: CellPoint): Vec2 {
  return [point[0] * CELL_SIZE, CELL_TOP - point[1] * CELL_SIZE];
}
