/**
 * Stage 5 of the pipeline: glyph outlines → an installable OpenType font.
 *
 * opentype.js writes a CFF-flavoured OpenType file (.otf). Our quadratic
 * curves are converted to cubics losslessly on write (every quadratic is
 * exactly representable as a cubic), so nothing is approximated here.
 */
import { Font, Glyph, Path } from './opentype';

import { CHARSET, type CharInfo } from './charset';
import { GlyphCache } from './glyph';
import { FONT_ASCENDER, FONT_DESCENDER, UNITS_PER_EM } from './metrics';
import type { GlyphOutline, PathCommand, Project } from './types';

export const DEFAULT_FAMILY_NAME = 'My Handwriting';
const MANUFACTURER = 'Made with Scrawl';

/** How each supported character is covered by the current project. */
export type Coverage = 'drawn' | 'fallback' | 'missing';

export interface GlyphPlanEntry {
  readonly info: CharInfo;
  readonly outline: GlyphOutline;
  /** Code points this glyph answers to: its own, aliases, and any case fallbacks. */
  readonly codePoints: readonly number[];
}

export interface FontPlan {
  readonly entries: readonly GlyphPlanEntry[];
  readonly coverage: ReadonlyMap<string, Coverage>;
}

export interface BuiltFont {
  readonly buffer: ArrayBuffer;
  readonly familyName: string;
  readonly postScriptName: string;
  readonly glyphCount: number;
  readonly coverage: ReadonlyMap<string, Coverage>;
}

/**
 * Family names end up in OS font menus and the name table. Keep them to
 * printable ASCII and within the 31 characters older Windows apps allow.
 */
export function sanitizeFamilyName(name: string): string {
  const cleaned = name
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/[^A-Za-z0-9 \-_.]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31)
    .trim();
  return cleaned || DEFAULT_FAMILY_NAME;
}

/** PostScript names allow no spaces and only a restricted ASCII set (max 63 chars). */
export function postScriptNameFor(familyName: string): string {
  const base = familyName.replace(/[^A-Za-z0-9-]/g, '').slice(0, 54) || 'Handwriting';
  return `${base}-Regular`;
}

function otherCase(char: string): string | null {
  const upper = char.toUpperCase();
  const lower = char.toLowerCase();
  if (upper === lower) return null;
  return char === upper ? lower : upper;
}

/**
 * Decide which glyphs go into the font and which code points each one serves.
 * Pure and fast, so the UI can also use it to show coverage.
 */
export function planFont(project: Project, cache = new GlyphCache()): FontPlan {
  const outlines = new Map<string, GlyphOutline>();
  for (const info of CHARSET) {
    const strokes = project.glyphs[info.char];
    if (!strokes || strokes.length === 0) continue;
    const outline = cache.get(strokes, project.style);
    if (outline) outlines.set(info.char, outline);
  }

  const coverage = new Map<string, Coverage>();
  const extraCodePoints = new Map<string, number[]>();
  for (const info of CHARSET) {
    if (outlines.has(info.char)) {
      coverage.set(info.char, 'drawn');
      continue;
    }
    const partner = project.style.caseFallback ? otherCase(info.char) : null;
    if (partner && outlines.has(partner)) {
      coverage.set(info.char, 'fallback');
      const list = extraCodePoints.get(partner) ?? [];
      list.push(info.char.charCodeAt(0));
      extraCodePoints.set(partner, list);
    } else {
      coverage.set(info.char, 'missing');
    }
  }

  const entries: GlyphPlanEntry[] = [];
  for (const info of CHARSET) {
    const outline = outlines.get(info.char);
    if (!outline) continue;
    entries.push({
      info,
      outline,
      codePoints: [info.char.charCodeAt(0), ...info.aliases, ...(extraCodePoints.get(info.char) ?? [])],
    });
  }
  return { entries, coverage };
}

function toOpentypePath(commands: readonly PathCommand[]): Path {
  const path = new Path();
  for (const c of commands) {
    switch (c.type) {
      case 'M':
        path.moveTo(c.x, c.y);
        break;
      case 'L':
        path.lineTo(c.x, c.y);
        break;
      case 'Q':
        path.quadraticCurveTo(c.x1, c.y1, c.x, c.y);
        break;
      case 'Z':
        path.close();
        break;
    }
  }
  return path;
}

/** The required `.notdef` glyph: an empty box, the conventional "missing glyph" shape. */
function notdefGlyph(): Glyph {
  const path = new Path();
  const [x0, x1, y0, y1, t] = [60, 440, 0, 700, 40];
  path.moveTo(x0, y0);
  path.lineTo(x1, y0);
  path.lineTo(x1, y1);
  path.lineTo(x0, y1);
  path.close();
  // Inner contour wound the opposite way punches the hole.
  path.moveTo(x0 + t, y0 + t);
  path.lineTo(x0 + t, y1 - t);
  path.lineTo(x1 - t, y1 - t);
  path.lineTo(x1 - t, y0 + t);
  path.close();
  return new Glyph({ name: '.notdef', advanceWidth: 500, path });
}

export interface BuildFontOptions {
  /** Fixed timestamp for reproducible builds (seconds since 1970). */
  readonly createdTimestamp?: number;
}

/** Seconds between 1904-01-01 (the OpenType epoch) and 1970-01-01. */
const MAC_EPOCH_OFFSET = 2_082_844_800;

function tableChecksum(view: DataView, offset: number, length: number): number {
  let sum = 0;
  const end = offset + length;
  for (let i = offset; i < end; i += 4) {
    let word = 0;
    for (let k = 0; k < 4; k++) word = (word << 8) | (i + k < end ? view.getUint8(i + k) : 0);
    sum = (sum + (word >>> 0)) >>> 0;
  }
  return sum;
}

/** Set head.modified to `seconds` (Unix time) and fix the checksums to match. */
export function pinModifiedTime(buffer: ArrayBuffer, seconds: number): void {
  const view = new DataView(buffer);
  const numTables = view.getUint16(4);
  for (let i = 0; i < numTables; i++) {
    const entry = 12 + i * 16;
    if (view.getUint32(entry) !== 0x68656164 /* 'head' */) continue;
    const offset = view.getUint32(entry + 8);
    const length = view.getUint32(entry + 12);
    const stamp = seconds + MAC_EPOCH_OFFSET;
    view.setUint32(offset + 28, Math.floor(stamp / 2 ** 32));
    view.setUint32(offset + 32, stamp >>> 0);
    view.setUint32(offset + 8, 0);
    view.setUint32(entry + 4, tableChecksum(view, offset, length));
    view.setUint32(offset + 8, (0xb1b0afba - tableChecksum(view, 0, buffer.byteLength)) >>> 0);
    return;
  }
}

/** Build the complete font. Throws only on programmer error; empty projects still produce a valid font. */
export function buildFont(project: Project, cache = new GlyphCache(), options: BuildFontOptions = {}): BuiltFont {
  const plan = planFont(project, cache);
  const familyName = sanitizeFamilyName(project.name);
  const postScriptName = postScriptNameFor(familyName);

  const glyphs: Glyph[] = [
    notdefGlyph(),
    new Glyph({
      name: 'space',
      unicodes: [0x20, 0xa0],
      advanceWidth: Math.round(project.style.wordSpacing),
      path: new Path(),
    }),
  ];
  for (const entry of plan.entries) {
    glyphs.push(
      new Glyph({
        name: entry.info.glyphName,
        unicode: entry.codePoints[0] as number,
        unicodes: [...entry.codePoints],
        advanceWidth: entry.outline.advanceWidth,
        path: toOpentypePath(entry.outline.commands),
      }),
    );
  }

  const designer = project.designer
    .replace(/[^\x20-\x7e]/g, '')
    .trim()
    .slice(0, 64);
  const font = new Font({
    familyName,
    styleName: 'Regular',
    unitsPerEm: UNITS_PER_EM,
    ascender: FONT_ASCENDER,
    descender: FONT_DESCENDER,
    weightClass: 400,
    manufacturer: MANUFACTURER,
    version: 'Version 1.000',
    description: 'A handwriting font drawn with Scrawl.',
    ...(designer ? { designer } : {}),
    ...(options.createdTimestamp !== undefined ? { createdTimestamp: options.createdTimestamp } : {}),
    glyphs,
  });
  // `fullName` and `postScriptName` are not constructor options in every
  // opentype.js release, so set them on the name records directly.
  for (const platform of ['unicode', 'macintosh', 'windows'] as const) {
    const names = font.names[platform];
    if (names) {
      names.fullName = { en: `${familyName} Regular` };
      names.postScriptName = { en: postScriptName };
    }
  }

  const buffer = font.toArrayBuffer();
  // opentype.js stamps head.modified with the current time even when a
  // creation time is given, so two builds straddling a second differ. Pin it.
  if (options.createdTimestamp !== undefined) pinModifiedTime(buffer, options.createdTimestamp);
  return {
    buffer,
    familyName,
    postScriptName,
    glyphCount: glyphs.length,
    coverage: plan.coverage,
  };
}
