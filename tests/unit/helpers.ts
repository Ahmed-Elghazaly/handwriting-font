import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { CELL_SIZE, CELL_TOP } from '../../src/core/metrics';
import { DEFAULT_STYLE, makeStroke, parseProject } from '../../src/core/project';
import type { CellPoint, Project, Stroke, StyleSettings } from '../../src/core/types';

/** Convert a font-space point to the cell space strokes are stored in. */
export function cell(x: number, y: number, pressure = 0.5): CellPoint {
  return [x / CELL_SIZE, (CELL_TOP - y) / CELL_SIZE, pressure];
}

/** A straight stroke between two font-space points, sampled every `step` units. */
export function line(x0: number, y0: number, x1: number, y1: number, step = 10): Stroke {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step));
  const pts: CellPoint[] = [];
  for (let i = 0; i <= n; i++) pts.push(cell(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n));
  return makeStroke(pts, false);
}

/** A closed circular stroke, like an "o". */
export function circle(cx: number, cy: number, r: number, steps = 72): Stroke {
  const pts: CellPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    pts.push(cell(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
  }
  return makeStroke(pts, false);
}

/** Deterministic style for geometry tests: monoline, no smoothing tricks. */
export const MONO: StyleSettings = { ...DEFAULT_STYLE, thinning: 0, streamline: 0, smoothing: 0.5, weight: 40 };

export function loadSample(): Project {
  const path = fileURLToPath(new URL('../../src/sample/sample-project.json', import.meta.url));
  return parseProject(JSON.parse(readFileSync(path, 'utf8')));
}
