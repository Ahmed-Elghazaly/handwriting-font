/**
 * Generates `src/sample/sample-project.json`: a complete alphabet of
 * believable "handwriting" used for the first-run demo and as the fixture for
 * end-to-end font tests.
 *
 * Source shapes are the public-domain Hershey Sans 1-stroke centre lines
 * (see NOTICE.md for the required acknowledgement). Each glyph is turned into
 * pen input the same way a real person's drawing is stored: points in cell
 * space with a pressure value. To make the result read as handwriting rather
 * than a plotter font, every glyph gets a small seeded random slant, rotation,
 * scale and baseline shift, every stroke a low-frequency wobble, and the pen a
 * pressure profile that swells mid-stroke and lightens at the ends.
 *
 * Usage: node scripts/make-sample.ts <path to HersheySans1.svg>
 * The output is deterministic, so re-running it produces an identical file.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CHARSET } from '../src/core/charset';
import { CELL_SIZE, CELL_TOP } from '../src/core/metrics';
import { createProject, makeStroke } from '../src/core/project';
import type { CellPoint, Stroke } from '../src/core/types';

const svgPath = process.argv[2];
if (!svgPath) {
  console.error('Usage: node scripts/make-sample.ts <HersheySans1.svg>');
  process.exit(1);
}

/** mulberry32: tiny, fast, seedable PRNG so the sample is reproducible. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const decode = (s: string): string =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

type P = [number, number];

/** Parse the Hershey SVG font into polylines (font units, y up), keyed by character. */
function parseHershey(svg: string): Map<string, P[][]> {
  const glyphs = new Map<string, P[][]>();
  for (const match of svg.matchAll(/<glyph unicode="([^"]+)"([^>]*)\/>/g)) {
    const char = decode(match[1] ?? '');
    const d = / d="([^"]*)"/.exec(match[2] ?? '')?.[1];
    if (!d) continue;
    const lines: P[][] = [];
    for (const part of d
      .split('M')
      .map((s) => s.trim())
      .filter(Boolean)) {
      const nums = part.replace(/L/g, ' ').trim().split(/\s+/).map(Number);
      const line: P[] = [];
      for (let i = 0; i + 1 < nums.length; i += 2) line.push([nums[i] as number, nums[i + 1] as number]);
      if (line.length > 0) lines.push(line);
    }
    glyphs.set(char, lines);
  }
  return glyphs;
}

/** Resample a polyline at a fixed step so the pen model sees dense, even input. */
function densify(line: P[], step: number): P[] {
  const out: P[] = [line[0] as P];
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1] as P;
    const [bx, by] = line[i] as P;
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out;
}

const SCALE = 1.04;
const svg = readFileSync(svgPath, 'utf8');
const hershey = parseHershey(svg);
const glyphs: Record<string, Stroke[]> = {};

CHARSET.forEach((info, index) => {
  const lines = hershey.get(info.char);
  if (!lines || lines.length === 0) return;
  const random = rng(1000 + index * 7919);
  const jitter = (amount: number): number => (random() * 2 - 1) * amount;

  const slant = 0.12 + jitter(0.04); // ~7° forward lean, like most right-handed writing
  const rotation = jitter(0.035);
  const scale = SCALE * (1 + jitter(0.03));
  const baseline = jitter(10);
  const xs = lines.flat().map((p) => p[0]);
  const centre = (Math.min(...xs) + Math.max(...xs)) / 2;

  glyphs[info.char] = lines.map((line) => {
    const pts = line.length === 1 ? line : densify(line, 14);
    const phase = random() * Math.PI * 2;
    const freq = 0.6 + random() * 0.8;
    const wobble = 3 + random() * 4;
    const cellPoints: CellPoint[] = pts.map(([hx, hy], i) => {
      const t = pts.length === 1 ? 0.5 : i / (pts.length - 1);
      // Centre horizontally, lean, rotate slightly, then add a gentle wobble.
      let x = (hx - centre) * scale + slant * hy * scale;
      let y = hy * scale + baseline;
      const cos = Math.cos(rotation);
      const sin = Math.sin(rotation);
      [x, y] = [x * cos - y * sin, x * sin + y * cos];
      x += Math.sin(phase + t * Math.PI * 2 * freq) * wobble;
      y += Math.cos(phase * 1.3 + t * Math.PI * 2 * freq) * wobble * 0.6;
      // Pressure: light touch-down, firm middle, light lift-off.
      const pressure = 0.32 + 0.38 * Math.sin(Math.PI * Math.min(1, Math.max(0, t))) + jitter(0.05);
      return [(x + CELL_SIZE / 2) / CELL_SIZE, (CELL_TOP - y) / CELL_SIZE, Math.min(1, Math.max(0.05, pressure))];
    });
    // Three decimals is ~1.3 font units: far below what anyone can see, and it halves the file.
    const r = (v: number): number => Math.round(v * 1000) / 1000;
    return makeStroke(
      cellPoints.map(([x, y, p]) => [r(x), r(y), r(p)] as const),
      true,
    );
  });
});

const project = createProject({ name: 'Scrawl Sample', designer: 'Scrawl', glyphs, isSample: true });
const here = dirname(fileURLToPath(import.meta.url));
const outPath = join(here, '..', 'src', 'sample', 'sample-project.json');
writeFileSync(outPath, `${JSON.stringify(project)}\n`);
console.log(`Wrote ${Object.keys(glyphs).length} glyphs to ${outPath}`);
