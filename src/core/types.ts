/**
 * Shared data model for Scrawl.
 *
 * Everything in `src/core` is pure and DOM-free so it can be unit-tested in
 * Node and, if needed, moved into a Web Worker without changes.
 */

/**
 * One sampled pen position in *cell space*: `x` and `y` are normalised to the
 * drawing cell (0..1, y pointing down, like the screen) and `pressure` is 0..1.
 * A tuple keeps stored projects compact (thousands of points per alphabet).
 */
export type CellPoint = readonly [x: number, y: number, pressure: number];

/** A point in *font space*: font units, y pointing up, baseline at y = 0. */
export type Vec2 = readonly [x: number, y: number];

/** A closed polygon ring in font space. The closing point is NOT repeated. */
export type Ring = Vec2[];

/** A polygon: one outer ring followed by zero or more holes. */
export type Polygon = Ring[];

export interface Stroke {
  readonly points: readonly CellPoint[];
  /**
   * True when the input device reported real pressure (a stylus). Finger and
   * mouse input report a constant, so we let perfect-freehand simulate
   * pressure from drawing speed instead.
   */
  readonly hasPressure: boolean;
}

/** Pen and spacing settings that apply to the whole font. */
export interface StyleSettings {
  /** Nib diameter in font units. */
  readonly weight: number;
  /** How much pressure/speed thins the line (0 = monoline, 1 = very thin). */
  readonly thinning: number;
  /** Softens the outline edge (0..1). */
  readonly smoothing: number;
  /** Pulls the line towards a smoothed path, removing hand jitter (0..1). */
  readonly streamline: number;
  /** Side bearing added to each side of every glyph, in font units. */
  readonly letterSpacing: number;
  /** Advance width of the space character, in font units. */
  readonly wordSpacing: number;
  /** Use a drawn capital for a missing lowercase letter, and vice versa. */
  readonly caseFallback: boolean;
}

export interface Project {
  readonly schema: 1;
  /** Font family name chosen by the user. */
  readonly name: string;
  /** Optional designer credit written into the font's name table. */
  readonly designer: string;
  /** Drawn glyphs keyed by the character they represent. */
  readonly glyphs: Readonly<Record<string, readonly Stroke[]>>;
  readonly style: StyleSettings;
  /** True while the bundled sample handwriting is loaded. */
  readonly isSample: boolean;
}

/** A path command in font space, the subset that fonts need. */
export type PathCommand =
  | { readonly type: 'M'; readonly x: number; readonly y: number }
  | { readonly type: 'L'; readonly x: number; readonly y: number }
  | {
      readonly type: 'Q';
      readonly x1: number;
      readonly y1: number;
      readonly x: number;
      readonly y: number;
    }
  | { readonly type: 'Z' };

/** A glyph ready to be written into a font. */
export interface GlyphOutline {
  /** Commands already shifted so the ink starts at the left side bearing. */
  readonly commands: readonly PathCommand[];
  readonly advanceWidth: number;
  readonly bounds: Bounds;
}

export interface Bounds {
  readonly xMin: number;
  readonly yMin: number;
  readonly xMax: number;
  readonly yMax: number;
}
