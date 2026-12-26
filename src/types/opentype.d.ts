/**
 * Minimal type declarations for the parts of opentype.js 2.x that Scrawl uses.
 * opentype.js 2 ships without types, and @types/opentype.js describes 1.x.
 */
declare module 'opentype.js' {
  export class Path {
    commands: PathCommand[];
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    quadraticCurveTo(x1: number, y1: number, x: number, y: number): void;
    close(): void;
  }

  export type PathCommand =
    | { type: 'M' | 'L'; x: number; y: number }
    | { type: 'Q'; x1: number; y1: number; x: number; y: number }
    | { type: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
    | { type: 'Z' };

  export interface GlyphOptions {
    name: string;
    unicode?: number;
    unicodes?: number[];
    advanceWidth: number;
    path: Path;
  }

  export class Glyph {
    constructor(options: GlyphOptions);
    name: string;
    unicode?: number;
    unicodes: number[];
    advanceWidth: number;
    path: Path | (() => Path);
    getPath(x?: number, y?: number, fontSize?: number): Path;
    getBoundingBox(): { x1: number; y1: number; x2: number; y2: number };
  }

  export interface FontOptions {
    familyName: string;
    styleName: string;
    unitsPerEm: number;
    ascender: number;
    descender: number;
    designer?: string;
    designerURL?: string;
    manufacturer?: string;
    manufacturerURL?: string;
    license?: string;
    licenseURL?: string;
    version?: string;
    description?: string;
    copyright?: string;
    trademark?: string;
    weightClass?: number;
    createdTimestamp?: number;
    glyphs: Glyph[];
  }

  export interface GlyphSet {
    length: number;
    get(index: number): Glyph;
  }

  export class Font {
    constructor(options: FontOptions);
    names: Partial<Record<'unicode' | 'macintosh' | 'windows', Record<string, Record<string, string>>>>;
    unitsPerEm: number;
    ascender: number;
    descender: number;
    glyphs: GlyphSet;
    numGlyphs: number;
    tables: Record<string, unknown>;
    charToGlyph(char: string): Glyph;
    hasChar(char: string): boolean;
    getAdvanceWidth(text: string, fontSize?: number): number;
    toArrayBuffer(): ArrayBuffer;
  }

  export function parse(buffer: ArrayBuffer | Uint8Array, options?: Record<string, unknown>): Font;
}
