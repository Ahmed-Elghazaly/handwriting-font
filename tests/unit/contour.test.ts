import { describe, expect, it } from 'vitest';

import {
  commandsBounds,
  commandsToSvgPath,
  polygonsToCommands,
  ringToCommands,
  translateCommands,
} from '../../src/core/contour';
import { signedArea } from '../../src/core/geometry';
import { glyphPolygons } from '../../src/core/outline';
import type { PathCommand, Ring, Vec2 } from '../../src/core/types';
import { MONO, circle } from './helpers';

/** Split a command list into contours of on-curve points. */
function contours(commands: readonly PathCommand[]): Vec2[][] {
  const out: Vec2[][] = [];
  for (const c of commands) {
    if (c.type === 'M') out.push([[c.x, c.y]]);
    else if (c.type !== 'Z') out[out.length - 1]?.push([c.x, c.y]);
  }
  return out;
}

const square: Ring = [
  [0, 0],
  [100, 0],
  [100, 100],
  [0, 100],
];

describe('ringToCommands', () => {
  it('produces one closed quadratic contour with a curve per vertex', () => {
    const commands = ringToCommands(square);
    expect(commands[0]?.type).toBe('M');
    expect(commands.at(-1)?.type).toBe('Z');
    expect(commands.filter((c) => c.type === 'Q')).toHaveLength(square.length);
  });

  it('starts and ends on the same edge midpoint so the contour closes smoothly', () => {
    const commands = ringToCommands(square);
    const first = commands[0];
    const lastCurve = commands.at(-2);
    expect(first).toMatchObject({ x: 0, y: 50 });
    expect(lastCurve).toMatchObject({ x: 0, y: 50 });
  });

  it('rejects rings with fewer than three points', () => {
    expect(ringToCommands(square.slice(0, 2))).toEqual([]);
  });
});

describe('polygonsToCommands', () => {
  it('winds outer contours counter-clockwise and holes clockwise (CFF convention)', () => {
    const commands = polygonsToCommands(glyphPolygons([circle(300, 200, 180)], MONO));
    const [outer, hole] = contours(commands);
    expect(outer && signedArea(outer)).toBeGreaterThan(0);
    expect(hole && signedArea(hole)).toBeLessThan(0);
  });

  it('reverses a clockwise outer ring', () => {
    const [contour] = contours(polygonsToCommands([[[...square].reverse()]]));
    expect(contour && signedArea(contour)).toBeGreaterThan(0);
  });

  it('uses integer coordinates only', () => {
    const commands = polygonsToCommands(glyphPolygons([circle(301.3, 203.7, 177.9)], MONO));
    for (const c of commands) {
      if (c.type === 'Z') continue;
      expect(Number.isInteger(c.x) && Number.isInteger(c.y)).toBe(true);
      if (c.type === 'Q') expect(Number.isInteger(c.x1) && Number.isInteger(c.y1)).toBe(true);
    }
  });

  it('drops specks too small to see', () => {
    const speck: Ring = [
      [0, 0],
      [1, 0],
      [1, 1],
    ];
    expect(polygonsToCommands([[speck]])).toEqual([]);
  });
});

describe('commandsBounds', () => {
  it('finds the true extremum of a curve, not its control point', () => {
    const commands: PathCommand[] = [
      { type: 'M', x: 0, y: 0 },
      { type: 'Q', x1: 50, y1: 100, x: 100, y: 0 },
      { type: 'Z' },
    ];
    // The curve peaks at y = 50, halfway to its control point.
    expect(commandsBounds(commands)).toEqual({ xMin: 0, yMin: 0, xMax: 100, yMax: 50 });
  });

  it('returns null for an empty path', () => {
    expect(commandsBounds([])).toBeNull();
  });
});

describe('translateCommands and commandsToSvgPath', () => {
  it('moves every point and flips y for SVG', () => {
    const moved = translateCommands(
      [{ type: 'M', x: 0, y: 10 }, { type: 'L', x: 5, y: 10 }, { type: 'Q', x1: 1, y1: 2, x: 3, y: 4 }, { type: 'Z' }],
      10,
    );
    expect(commandsToSvgPath(moved)).toBe('M10 -10L15 -10Q11 -2 13 -4Z');
  });
});
