/**
 * The pipeline inspector: shows each stage of the stroke → glyph pipeline for
 * the character on the pad, with real point counts. It runs the same core
 * functions as the font builder, so it is a faithful picture of the process.
 */
import { polygonsToCommands } from '../core/contour';
import { CELL_SIZE, CELL_TOP, GUIDES } from '../core/metrics';
import { strokeOutline, strokeToFontPoints, unionRings } from '../core/outline';
import type { PathCommand, Ring, Stroke, StyleSettings } from '../core/types';
import { h, svg } from './dom';

interface Stage {
  readonly title: string;
  readonly body: string;
  readonly art: SVGSVGElement;
  readonly stat: HTMLElement;
}

const STAGES: readonly { title: string; body: string }[] = [
  { title: 'Pen samples', body: 'Every position the pointer reports, with pressure, stored per stroke.' },
  {
    title: 'Ink outlines',
    body: 'perfect-freehand models a nib: each stroke becomes a filled shape whose width follows pressure and speed.',
  },
  {
    title: 'One clean shape',
    body: 'A polygon union merges overlapping strokes and cuts proper holes, so no rasteriser ever sees an overlap.',
  },
  {
    title: 'Font curves',
    body: 'Simplified, wound the way OpenType expects, and fitted with smooth quadratic curves. Dots are on-curve points.',
  },
];

const fmt = new Intl.NumberFormat();

function ringD(ring: Ring): string {
  return `${ring.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${(-y).toFixed(1)}`).join('')}Z`;
}

function commandsD(commands: readonly PathCommand[]): string {
  return commands
    .map((c) =>
      c.type === 'Z' ? 'Z' : c.type === 'Q' ? `Q${c.x1} ${-c.y1} ${c.x} ${-c.y}` : `${c.type}${c.x} ${-c.y}`,
    )
    .join('');
}

export class PipelineInspector {
  private readonly stages: Stage[];

  constructor(list: HTMLElement) {
    this.stages = STAGES.map((stage, index) => {
      const art = svg('svg', {
        class: 'stage-art',
        viewBox: `0 ${-CELL_TOP} ${CELL_SIZE} ${CELL_SIZE}`,
        'aria-hidden': 'true',
      });
      const stat = h('span', { class: 'stage-stat' });
      list.append(
        h('li', { class: 'stage' }, [
          art,
          h('div', { class: 'stage-copy' }, [
            h('h3', {}, [h('span', { class: 'stage-num', text: String(index + 1) }), stage.title]),
            stat,
            h('p', { text: stage.body }),
          ]),
        ]),
      );
      return { ...stage, art, stat };
    });
  }

  update(strokes: readonly Stroke[], style: StyleSettings): void {
    const [samples, outlines, union, curves] = this.stages as [Stage, Stage, Stage, Stage];
    for (const stage of this.stages) {
      stage.art.replaceChildren(
        svg('line', { class: 'stage-baseline', x1: 0, x2: CELL_SIZE, y1: -GUIDES.baseline, y2: -GUIDES.baseline }),
      );
    }

    if (strokes.length === 0) {
      for (const stage of this.stages) stage.stat.textContent = 'Draw on the pad to see this step.';
      return;
    }

    // 1. Raw samples
    let sampleCount = 0;
    for (const stroke of strokes) {
      for (const [x, y] of strokeToFontPoints(stroke)) {
        sampleCount++;
        samples.art.append(svg('circle', { class: 'pt', cx: x.toFixed(1), cy: (-y).toFixed(1), r: 7 }));
      }
    }
    samples.stat.textContent = `${fmt.format(sampleCount)} samples in ${strokes.length} stroke${strokes.length === 1 ? '' : 's'}`;

    // 2. Per-stroke outlines, translucent so overlaps show
    const rings = strokes.map((s) => strokeOutline(s, style));
    for (const ring of rings) outlines.art.append(svg('path', { class: 'ink-soft', d: ringD(ring) }));
    outlines.stat.textContent = `${rings.length} outline${rings.length === 1 ? '' : 's'}, ${fmt.format(rings.reduce((n, r) => n + r.length, 0))} points`;

    // 3. Union
    const polygons = unionRings(rings);
    const unionPoints = polygons.flat().reduce((n, r) => n + r.length, 0);
    union.art.append(svg('path', { class: 'ink', 'fill-rule': 'evenodd', d: polygons.flat().map(ringD).join('') }));
    const holes = polygons.reduce((n, p) => n + p.length - 1, 0);
    union.stat.textContent = `${polygons.length} shape${polygons.length === 1 ? '' : 's'}${holes ? `, ${holes} hole${holes === 1 ? '' : 's'}` : ''}, ${fmt.format(unionPoints)} points`;

    // 4. Final curves with on-curve points
    const commands = polygonsToCommands(polygons);
    curves.art.append(svg('path', { class: 'ink-line', d: commandsD(commands) }));
    let segments = 0;
    for (const c of commands) {
      if (c.type === 'Q') {
        segments++;
        curves.art.append(svg('circle', { class: 'pt-on', cx: c.x, cy: -c.y, r: 9 }));
      }
    }
    const saved = unionPoints > 0 ? Math.round((1 - segments / unionPoints) * 100) : 0;
    curves.stat.textContent = `${fmt.format(segments)} curves, ${saved}% fewer points`;
  }
}
