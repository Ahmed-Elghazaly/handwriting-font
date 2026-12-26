/**
 * The alphabet grid: one tile per character, with a live thumbnail of the
 * glyph exactly as it will appear in the font.
 */
import { CHARSET, GROUP_LABELS, type CharGroup } from '../core/charset';
import { commandsToSvgPath } from '../core/contour';
import type { Coverage } from '../core/font';
import { CELL_SIZE, CELL_TOP } from '../core/metrics';
import type { GlyphOutline } from '../core/types';
import { h, svg } from './dom';
import type { Store } from './store';

interface Tile {
  readonly button: HTMLButtonElement;
  readonly path: SVGPathElement;
}

/** Human-readable name for a character, used in labels and the pad header. */
export function describeChar(char: string): string {
  const info = CHARSET.find((c) => c.char === char);
  if (!info) return char;
  switch (info.group) {
    case 'upper':
      return `Capital ${char}`;
    case 'lower':
      return `Lowercase ${char}`;
    case 'digit':
      return `Number ${char}`;
    case 'punct':
      return info.glyphName.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
  }
}

export class GlyphGrid {
  private readonly tiles = new Map<string, Tile>();

  constructor(
    container: HTMLElement,
    private readonly store: Store,
  ) {
    const groups = new Map<CharGroup, HTMLElement>();
    for (const info of CHARSET) {
      let list = groups.get(info.group);
      if (!list) {
        list = h('div', { class: 'tiles', role: 'group', 'aria-label': GROUP_LABELS[info.group] });
        container.append(h('h3', { class: 'group-title', text: GROUP_LABELS[info.group] }), list);
        groups.set(info.group, list);
      }
      const path = svg('path', { class: 'tile-ink' });
      const art = svg('svg', {
        class: 'tile-art',
        viewBox: `0 ${-CELL_TOP} ${CELL_SIZE} ${CELL_SIZE}`,
        'aria-hidden': 'true',
      });
      art.append(svg('line', { class: 'tile-baseline', x1: 0, x2: CELL_SIZE, y1: 0, y2: 0 }), path);
      const button = h('button', { class: 'tile', type: 'button', 'data-char': info.char }, [
        h('span', { class: 'tile-char', text: info.char }),
        art,
      ]);
      button.addEventListener('click', () => {
        store.select(info.char);
        document.getElementById('pad')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
      list.append(button);
      this.tiles.set(info.char, { button, path });
    }
  }

  /** Update thumbnails, states and labels. `outlineFor` returns the outline used for a character (drawn or borrowed). */
  update(coverage: ReadonlyMap<string, Coverage>, outlineFor: (char: string) => GlyphOutline | null): void {
    const { current } = this.store.get();
    for (const [char, tile] of this.tiles) {
      const state = coverage.get(char) ?? 'missing';
      const outline = state === 'missing' ? null : outlineFor(char);
      const d = outline ? commandsToSvgPath(outline.commands) : '';
      if (tile.path.getAttribute('d') !== d) tile.path.setAttribute('d', d);
      if (outline) {
        // Centre the glyph horizontally in the tile; keep its height as drawn.
        const dx = (CELL_SIZE - outline.advanceWidth) / 2;
        tile.path.setAttribute('transform', `translate(${dx} 0)`);
      }
      tile.button.dataset.state = state;
      const isCurrent = char === current;
      tile.button.classList.toggle('is-current', isCurrent);
      if (isCurrent) tile.button.setAttribute('aria-current', 'true');
      else tile.button.removeAttribute('aria-current');
      const stateText = state === 'drawn' ? 'drawn' : state === 'fallback' ? 'uses the other case' : 'not drawn yet';
      tile.button.setAttribute('aria-label', `${describeChar(char)}, ${stateText}`);
    }
  }
}
