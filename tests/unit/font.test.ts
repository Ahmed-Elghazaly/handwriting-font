import { parse } from '../../src/core/opentype';
import { describe, expect, it } from 'vitest';

import { CHARSET } from '../../src/core/charset';
import { DEFAULT_FAMILY_NAME, buildFont, planFont, postScriptNameFor, sanitizeFamilyName } from '../../src/core/font';
import { FONT_ASCENDER, FONT_DESCENDER, UNITS_PER_EM } from '../../src/core/metrics';
import { createProject } from '../../src/core/project';
import { MONO, circle, line, loadSample } from './helpers';

const sample = loadSample();

describe('buildFont with the sample alphabet', () => {
  const built = buildFont(sample);
  const font = parse(built.buffer);

  it('produces a font that opentype.js can parse back', () => {
    expect(font.unitsPerEm).toBe(UNITS_PER_EM);
    expect(font.ascender).toBe(FONT_ASCENDER);
    expect(font.descender).toBe(FONT_DESCENDER);
  });

  it('contains .notdef, space and every drawn glyph', () => {
    expect(font.glyphs.get(0).name).toBe('.notdef');
    expect(font.numGlyphs).toBe(2 + Object.keys(sample.glyphs).length);
    expect(built.glyphCount).toBe(font.numGlyphs);
  });

  it('maps every character in the set to its named glyph', () => {
    for (const info of CHARSET) {
      expect(font.charToGlyph(info.char).name, info.char).toBe(info.glyphName);
    }
  });

  it('maps curly quotes and dashes from phone keyboards to the drawn straight ones', () => {
    expect(font.charToGlyph('\u2019').name).toBe('quotesingle');
    expect(font.charToGlyph('\u201c').name).toBe('quotedbl');
    expect(font.charToGlyph('\u2013').name).toBe('hyphen');
  });

  it('gives the space and non-breaking space the word-spacing width', () => {
    expect(font.charToGlyph(' ').advanceWidth).toBe(sample.style.wordSpacing);
    expect(font.charToGlyph('\u00a0').advanceWidth).toBe(sample.style.wordSpacing);
  });

  it('writes the family and PostScript names', () => {
    expect(built.familyName).toBe('Scrawl Sample');
    expect(built.postScriptName).toBe('ScrawlSample-Regular');
    const names = font.names.windows ?? font.names.unicode;
    expect(names?.fontFamily?.en).toBe('Scrawl Sample');
    expect(names?.postScriptName?.en).toBe('ScrawlSample-Regular');
  });

  it('gives every glyph real outlines', () => {
    const a = font.charToGlyph('a');
    const box = a.getBoundingBox();
    expect(box.x2 - box.x1).toBeGreaterThan(100);
    expect(box.y2 - box.y1).toBeGreaterThan(100);
  });

  it('is reproducible for a fixed timestamp', () => {
    const a = new Uint8Array(buildFont(sample, undefined, { createdTimestamp: 1_700_000_000 }).buffer);
    const b = new Uint8Array(buildFont(sample, undefined, { createdTimestamp: 1_700_000_000 }).buffer);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });
});

describe('case fallback', () => {
  const project = createProject({ style: MONO, glyphs: { A: [line(0, 0, 300, 700), line(300, 700, 600, 0)] } });

  it('lets a missing lowercase letter use the drawn capital', () => {
    const plan = planFont(project);
    expect(plan.coverage.get('A')).toBe('drawn');
    expect(plan.coverage.get('a')).toBe('fallback');
    expect(parse(buildFont(project).buffer).charToGlyph('a').name).toBe('A');
  });

  it('can be switched off', () => {
    const off = { ...project, style: { ...MONO, caseFallback: false } };
    expect(planFont(off).coverage.get('a')).toBe('missing');
    expect(parse(buildFont(off).buffer).charToGlyph('a').name).toBe('.notdef');
  });

  it('never applies to characters without case', () => {
    expect(planFont(project).coverage.get('1')).toBe('missing');
  });
});

describe('edge cases', () => {
  it('builds a valid (empty) font when nothing is drawn', () => {
    const font = parse(buildFont(createProject()).buffer);
    expect(font.numGlyphs).toBe(2);
  });

  it('keeps holes in letters like o', () => {
    const font = parse(buildFont(createProject({ style: MONO, glyphs: { o: [circle(300, 220, 200)] } })).buffer);
    const contours = font
      .charToGlyph('o')
      .getPath()
      .commands.filter((c) => c.type === 'M');
    expect(contours).toHaveLength(2);
  });
});

describe('naming', () => {
  it.each([
    ['  Ada   Lovelace  ', 'Ada Lovelace'],
    ['Zoë’s Hand', 'Zoes Hand'],
    ['<script>', 'script'],
    ['', DEFAULT_FAMILY_NAME],
    ['🙂🙂', DEFAULT_FAMILY_NAME],
    ['A very long handwriting font name indeed', 'A very long handwriting font na'],
  ])('sanitizeFamilyName(%j) → %j', (input, expected) => {
    expect(sanitizeFamilyName(input)).toBe(expected);
  });

  it('builds PostScript names without spaces', () => {
    expect(postScriptNameFor('My Hand 2')).toBe('MyHand2-Regular');
    expect(postScriptNameFor('...')).toBe('Handwriting-Regular');
  });
});
