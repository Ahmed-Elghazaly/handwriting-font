/**
 * Builds the bundled sample project into dist-fonts/sample.otf so it can be
 * checked by independent tools (scripts/verify_font.py).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { buildFont } from '../src/core/font';
import { parseProject } from '../src/core/project';

const project = parseProject(JSON.parse(readFileSync('src/sample/sample-project.json', 'utf8')));
const built = buildFont(project, undefined, { createdTimestamp: 1_767_225_600 });
mkdirSync('dist-fonts', { recursive: true });
writeFileSync('dist-fonts/sample.otf', new Uint8Array(built.buffer));
console.log(`dist-fonts/sample.otf: ${built.glyphCount} glyphs, ${built.buffer.byteLength} bytes`);
