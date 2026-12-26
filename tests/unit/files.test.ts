import { describe, expect, it } from 'vitest';

import { fileSlug, fontFaceCss, toBase64 } from '../../src/ui/files';

describe('toBase64', () => {
  it('matches Node for small and chunk-boundary-crossing buffers', () => {
    for (const size of [0, 1, 2, 3, 1000, 0x8000 + 7, 200_000]) {
      const bytes = new Uint8Array(size).map((_, i) => (i * 31 + 7) % 256);
      expect(toBase64(bytes.buffer)).toBe(Buffer.from(bytes).toString('base64'));
    }
  });
});

describe('fontFaceCss', () => {
  it('embeds the font and names the family', () => {
    const css = fontFaceCss('My "Hand"', new Uint8Array([1, 2, 3]).buffer);
    expect(css).toContain('font-family: "My Hand";');
    expect(css).toContain('url("data:font/otf;base64,AQID") format("opentype")');
  });
});

describe('fileSlug', () => {
  it.each([
    ['My Handwriting', 'My-Handwriting'],
    ['  weird / name!! ', 'weird-name'],
    ['***', 'handwriting'],
  ])('%j → %j', (input, expected) => {
    expect(fileSlug(input)).toBe(expected);
  });
});
