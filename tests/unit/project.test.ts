import { describe, expect, it } from 'vitest';

import { CHARSET, charInfo, supportedCodePoints } from '../../src/core/charset';
import {
  DEFAULT_STYLE,
  ProjectFormatError,
  STYLE_LIMITS,
  createProject,
  drawnCount,
  makeStroke,
  parseProject,
  serializeProject,
} from '../../src/core/project';
import { line, loadSample } from './helpers';

describe('charset', () => {
  it('has unique characters and glyph names', () => {
    expect(new Set(CHARSET.map((c) => c.char)).size).toBe(CHARSET.length);
    expect(new Set(CHARSET.map((c) => c.glyphName)).size).toBe(CHARSET.length);
  });

  it('covers A–Z, a–z and 0–9', () => {
    for (const ch of 'AZaz09') expect(charInfo(ch)).toBeDefined();
    expect(CHARSET.filter((c) => c.group === 'upper')).toHaveLength(26);
    expect(CHARSET.filter((c) => c.group === 'lower')).toHaveLength(26);
    expect(CHARSET.filter((c) => c.group === 'digit')).toHaveLength(10);
  });

  it('includes aliases and spaces in the supported code points', () => {
    const cps = supportedCodePoints();
    expect(cps.has(0x20)).toBe(true);
    expect(cps.has(0x2019)).toBe(true);
    expect(cps.has(0x41)).toBe(true);
  });
});

describe('makeStroke', () => {
  it('quantises points to four decimals', () => {
    const stroke = makeStroke([[0.123456, 0.987654, 0.55555]], true);
    expect(stroke.points[0]).toEqual([0.1235, 0.9877, 0.5556]);
    expect(stroke.hasPressure).toBe(true);
  });
});

describe('parseProject', () => {
  it('round-trips a serialised project', () => {
    const project = createProject({ name: 'Mine', glyphs: { A: [line(0, 0, 100, 700)] } });
    expect(parseProject(JSON.parse(serializeProject(project)))).toEqual(project);
  });

  it('round-trips the bundled sample', () => {
    const sample = loadSample();
    expect(parseProject(JSON.parse(serializeProject(sample)))).toEqual(sample);
    expect(drawnCount(sample)).toBeGreaterThan(70);
  });

  it.each([
    [null, 'Not a Scrawl project'],
    [[], 'Not a Scrawl project'],
    [{ schema: 2, glyphs: {} }, 'Unsupported project version: 2'],
    [{ schema: 1 }, 'Project has no glyphs'],
    [{ schema: 1, glyphs: { A: 'nope' } }, 'Glyph "A" is malformed'],
    [{ schema: 1, glyphs: { A: [{ points: [[0, 0]] }] } }, 'point 0 is malformed'],
    [{ schema: 1, glyphs: { A: [{ points: [] }] } }, 'stroke has 0 points'],
    [{ schema: 1, glyphs: { A: [{ points: [[0, NaN, 1]] }] } }, 'point 0 is malformed'],
  ])('rejects %j', (input, message) => {
    expect(() => parseProject(input)).toThrow(ProjectFormatError);
    expect(() => parseProject(input)).toThrow(message);
  });

  it('clamps out-of-range style values and fills in missing ones', () => {
    const project = parseProject({ schema: 1, glyphs: {}, style: { weight: 9999, thinning: -3 } });
    expect(project.style.weight).toBe(STYLE_LIMITS.weight.max);
    expect(project.style.thinning).toBe(STYLE_LIMITS.thinning.min);
    expect(project.style.wordSpacing).toBe(DEFAULT_STYLE.wordSpacing);
  });

  it('clamps wild coordinates and drops characters it does not know', () => {
    const project = parseProject({
      schema: 1,
      glyphs: { A: [{ points: [[50, -50, 4]] }], '☃': [{ points: [[0, 0, 0]] }] },
    });
    expect(project.glyphs.A?.[0]?.points[0]).toEqual([1.5, -0.5, 1]);
    expect(project.glyphs['☃']).toBeUndefined();
  });

  it('defaults names when they are missing', () => {
    const project = parseProject({ schema: 1, glyphs: {} });
    expect(project.name).toBe('My Handwriting');
    expect(project.designer).toBe('');
    expect(project.isSample).toBe(false);
  });
});
