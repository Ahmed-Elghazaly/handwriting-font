/**
 * Creating, validating and (de)serialising projects.
 *
 * Projects come from untrusted places (localStorage written by an older
 * version, a file the user opens), so `parseProject` validates every field
 * and rejects anything malformed instead of letting bad data reach the
 * geometry code.
 */
import { isSupportedChar } from './charset';
import type { CellPoint, Project, Stroke, StyleSettings } from './types';

export const DEFAULT_STYLE: StyleSettings = {
  weight: 56,
  thinning: 0.5,
  smoothing: 0.6,
  streamline: 0.45,
  letterSpacing: 32,
  wordSpacing: 300,
  caseFallback: true,
};

/** Allowed ranges for each numeric style field; the UI sliders use the same table. */
export const STYLE_LIMITS = {
  weight: { min: 16, max: 140, step: 1 },
  thinning: { min: 0, max: 0.9, step: 0.05 },
  smoothing: { min: 0, max: 1, step: 0.05 },
  streamline: { min: 0, max: 0.95, step: 0.05 },
  letterSpacing: { min: 0, max: 160, step: 1 },
  wordSpacing: { min: 120, max: 600, step: 5 },
} as const satisfies Record<string, { min: number; max: number; step: number }>;

/** Guard rails against absurd files: 2000 points is ~30 s of continuous drawing for one stroke. */
const MAX_STROKES_PER_GLYPH = 60;
const MAX_POINTS_PER_STROKE = 2000;

export function createProject(overrides: Partial<Project> = {}): Project {
  return {
    schema: 1,
    name: 'My Handwriting',
    designer: '',
    glyphs: {},
    style: DEFAULT_STYLE,
    isSample: false,
    ...overrides,
  };
}

/** Round to 4 decimals: sub-pixel precision on any screen, and ~40% smaller saved projects. */
const quantise = (v: number): number => Math.round(v * 10_000) / 10_000;

export function makeStroke(points: readonly CellPoint[], hasPressure: boolean): Stroke {
  return {
    points: points.map(([x, y, p]) => [quantise(x), quantise(y), quantise(p)] as const),
    hasPressure,
  };
}

export class ProjectFormatError extends Error {
  override name = 'ProjectFormatError';
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

function parseStroke(value: unknown, where: string): Stroke {
  if (!isObject(value) || !Array.isArray(value.points)) throw new ProjectFormatError(`${where}: not a stroke`);
  if (value.points.length === 0 || value.points.length > MAX_POINTS_PER_STROKE) {
    throw new ProjectFormatError(`${where}: stroke has ${value.points.length} points`);
  }
  const points = value.points.map((p: unknown, i): CellPoint => {
    if (!Array.isArray(p) || p.length !== 3 || !p.every(isFiniteNumber)) {
      throw new ProjectFormatError(`${where}: point ${i} is malformed`);
    }
    const [x, y, pressure] = p as [number, number, number];
    // Points may sit slightly outside the cell (a stroke can leave the pad), but not wildly.
    return [clamp(x, -0.5, 1.5), clamp(y, -0.5, 1.5), clamp(pressure, 0, 1)];
  });
  return { points, hasPressure: value.hasPressure === true };
}

function parseStyle(value: unknown): StyleSettings {
  if (!isObject(value)) return DEFAULT_STYLE;
  const read = (key: keyof typeof STYLE_LIMITS): number => {
    const raw = value[key];
    const { min, max } = STYLE_LIMITS[key];
    return isFiniteNumber(raw) ? clamp(raw, min, max) : DEFAULT_STYLE[key];
  };
  return {
    weight: read('weight'),
    thinning: read('thinning'),
    smoothing: read('smoothing'),
    streamline: read('streamline'),
    letterSpacing: read('letterSpacing'),
    wordSpacing: read('wordSpacing'),
    caseFallback: typeof value.caseFallback === 'boolean' ? value.caseFallback : DEFAULT_STYLE.caseFallback,
  };
}

/** Validate unknown JSON into a Project. Throws `ProjectFormatError` with a readable reason. */
export function parseProject(value: unknown): Project {
  if (!isObject(value)) throw new ProjectFormatError('Not a Scrawl project');
  if (value.schema !== 1) throw new ProjectFormatError(`Unsupported project version: ${String(value.schema)}`);
  if (!isObject(value.glyphs)) throw new ProjectFormatError('Project has no glyphs');

  const glyphs: Record<string, Stroke[]> = {};
  for (const [char, strokes] of Object.entries(value.glyphs)) {
    if (!isSupportedChar(char)) continue; // Ignore characters a future version may add.
    if (!Array.isArray(strokes) || strokes.length > MAX_STROKES_PER_GLYPH) {
      throw new ProjectFormatError(`Glyph "${char}" is malformed`);
    }
    if (strokes.length > 0) glyphs[char] = strokes.map((s, i) => parseStroke(s, `Glyph "${char}" stroke ${i}`));
  }

  return {
    schema: 1,
    name: typeof value.name === 'string' ? value.name.slice(0, 64) : 'My Handwriting',
    designer: typeof value.designer === 'string' ? value.designer.slice(0, 64) : '',
    glyphs,
    style: parseStyle(value.style),
    isSample: value.isSample === true,
  };
}

export function serializeProject(project: Project): string {
  return JSON.stringify(project);
}

export function drawnCount(project: Project): number {
  return Object.values(project.glyphs).filter((s) => s.length > 0).length;
}
