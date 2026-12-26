/**
 * One place to import opentype.js from.
 *
 * opentype.js has an ES module build (used by Vite) and a UMD build (what
 * plain Node resolves, as the package has no "exports" map). Under Node's ESM
 * loader the UMD build only exposes a default export, so normalise both
 * shapes here and let the rest of the code use named imports.
 */
import * as opentypeNs from 'opentype.js';

const opentype = (opentypeNs as unknown as { default?: typeof opentypeNs }).default ?? opentypeNs;

export const Font = opentype.Font;
export const Glyph = opentype.Glyph;
export const Path = opentype.Path;
export const parse = opentype.parse;
export type Font = opentypeNs.Font;
export type Glyph = opentypeNs.Glyph;
export type Path = opentypeNs.Path;
