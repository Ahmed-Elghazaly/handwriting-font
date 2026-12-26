/**
 * The characters a user can draw, grouped for the UI, with their PostScript
 * glyph names (from the Adobe Glyph List) and any extra code points that
 * should share the same drawing.
 */

export type CharGroup = 'upper' | 'lower' | 'digit' | 'punct';

export interface CharInfo {
  /** The character itself, used as the key in `Project.glyphs`. */
  readonly char: string;
  readonly group: CharGroup;
  /** Adobe Glyph List name, e.g. `A`, `a`, `zero`, `period`. */
  readonly glyphName: string;
  /**
   * Extra code points mapped to the same glyph. Phone keyboards type curly
   * quotes and dashes by default, so the straight versions cover them too.
   */
  readonly aliases: readonly number[];
}

const DIGIT_NAMES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'] as const;

const PUNCTUATION: readonly (readonly [string, string, readonly number[]])[] = [
  ['.', 'period', []],
  [',', 'comma', []],
  ['!', 'exclam', []],
  ['?', 'question', []],
  ["'", 'quotesingle', [0x2018, 0x2019]],
  ['"', 'quotedbl', [0x201c, 0x201d]],
  ['-', 'hyphen', [0x2010, 0x2013]],
  [':', 'colon', []],
  [';', 'semicolon', []],
  ['(', 'parenleft', []],
  [')', 'parenright', []],
  ['&', 'ampersand', []],
  ['@', 'at', []],
  ['#', 'numbersign', []],
  ['/', 'slash', []],
  ['+', 'plus', []],
  ['=', 'equal', []],
  ['%', 'percent', []],
  ['$', 'dollar', []],
  ['*', 'asterisk', []],
];

function range(from: string, to: string): string[] {
  const out: string[] = [];
  for (let c = from.charCodeAt(0); c <= to.charCodeAt(0); c++) out.push(String.fromCharCode(c));
  return out;
}

export const CHARSET: readonly CharInfo[] = [
  ...range('A', 'Z').map((char) => ({ char, group: 'upper' as const, glyphName: char, aliases: [] })),
  ...range('a', 'z').map((char) => ({ char, group: 'lower' as const, glyphName: char, aliases: [] })),
  ...DIGIT_NAMES.map((glyphName, i) => ({
    char: String(i),
    group: 'digit' as const,
    glyphName,
    aliases: [],
  })),
  ...PUNCTUATION.map(([char, glyphName, aliases]) => ({ char, group: 'punct' as const, glyphName, aliases })),
];

export const GROUP_LABELS: Readonly<Record<CharGroup, string>> = {
  upper: 'Capitals',
  lower: 'Lowercase',
  digit: 'Numbers',
  punct: 'Punctuation',
};

const BY_CHAR = new Map(CHARSET.map((info) => [info.char, info]));

export function charInfo(char: string): CharInfo | undefined {
  return BY_CHAR.get(char);
}

export function isSupportedChar(char: string): boolean {
  return BY_CHAR.has(char);
}

/** Every code point the font can map, including aliases. */
export function supportedCodePoints(): Set<number> {
  const set = new Set<number>([0x20, 0xa0]);
  for (const info of CHARSET) {
    set.add(info.char.charCodeAt(0));
    for (const alias of info.aliases) set.add(alias);
  }
  return set;
}
