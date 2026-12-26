/**
 * The drawing pad: captures pen, finger or mouse input on a canvas and renders
 * strokes exactly as they will appear in the font.
 *
 * WYSIWYG is guaranteed by construction: the pad renders the same
 * perfect-freehand outlines, computed in font units by `core/outline`, that
 * the font builder uses. Only the final transform to screen pixels differs.
 */
import { charInfo } from '../core/charset';
import { CELL_SIZE, CELL_TOP, GUIDES, type GuideName } from '../core/metrics';
import { strokeOutline } from '../core/outline';
import { makeStroke } from '../core/project';
import { styleKey } from '../core/glyph';
import type { CellPoint, Ring, Stroke, StyleSettings } from '../core/types';
import type { Store } from './store';

interface Palette {
  paper: string;
  ink: string;
  guide: string;
  guideStrong: string;
  ghost: string;
  label: string;
}

const GUIDE_LABELS: Record<GuideName, string> = {
  ascender: 'ascender',
  capHeight: 'cap height',
  xHeight: 'x-height',
  baseline: 'baseline',
  descender: 'descender',
};

export class DrawingPad {
  /** Called when a stroke is about to start; return false to cancel it. */
  onStrokeStart: () => boolean = () => true;

  private readonly ctx: CanvasRenderingContext2D;
  private palette: Palette;
  private size = 0;
  private dpr = 1;
  private frame = 0;
  private activePointer: number | null = null;
  private livePoints: CellPoint[] = [];
  private liveHasPressure = false;
  private readonly outlineCache = new WeakMap<Stroke, { key: string; path: Path2D }>();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly store: Store,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.palette = this.readPalette();

    new ResizeObserver(() => this.resize()).observe(canvas);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerCancel);
    // Stop long-press menus and selection on touch devices.
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    store.subscribe((state, previous) => {
      if (
        state.current !== previous.current ||
        state.project.glyphs !== previous.project.glyphs ||
        state.project.style !== previous.project.style
      ) {
        this.invalidate();
      }
    });
    this.resize();
  }

  /** Re-read theme colours (called when the page theme changes). */
  refreshTheme(): void {
    this.palette = this.readPalette();
    this.invalidate();
  }

  private readPalette(): Palette {
    const css = getComputedStyle(this.canvas);
    const read = (name: string, fallback: string): string => css.getPropertyValue(name).trim() || fallback;
    return {
      paper: read('--pad-paper', '#ffffff'),
      ink: read('--pad-ink', '#15173d'),
      guide: read('--pad-guide', 'rgba(42,69,212,.18)'),
      guideStrong: read('--pad-guide-strong', 'rgba(42,69,212,.55)'),
      ghost: read('--pad-ghost', 'rgba(21,23,61,.07)'),
      label: read('--pad-label', 'rgba(21,23,61,.45)'),
    };
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.size = Math.max(1, Math.round(rect.width));
    this.canvas.width = Math.round(this.size * this.dpr);
    this.canvas.height = Math.round(this.size * this.dpr);
    this.invalidate();
  }

  invalidate(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  // ---- Input -------------------------------------------------------------

  private toCell(e: PointerEvent): CellPoint {
    const rect = this.canvas.getBoundingClientRect();
    const isPen = e.pointerType === 'pen';
    // Mouse and finger report 0.5 (or 0 when hovering); only a stylus gives real pressure.
    const pressure = isPen ? Math.max(0.05, e.pressure) : 0.5;
    return [(e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height, pressure];
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (this.activePointer !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    if (!this.onStrokeStart()) return;
    this.activePointer = e.pointerId;
    this.canvas.setPointerCapture(e.pointerId);
    this.liveHasPressure = e.pointerType === 'pen' && e.pressure > 0 && e.pressure !== 0.5;
    this.livePoints = [this.toCell(e)];
    this.invalidate();
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.activePointer) return;
    e.preventDefault();
    // Coalesced events recover the samples the browser merged between frames,
    // which keeps fast curves smooth on high-rate pens and touchscreens.
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    for (const ev of events.length > 0 ? events : [e]) this.livePoints.push(this.toCell(ev));
    if (e.pointerType === 'pen' && e.pressure !== 0.5 && e.pressure > 0) this.liveHasPressure = true;
    this.invalidate();
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.activePointer) return;
    this.activePointer = null;
    const points = this.livePoints;
    this.livePoints = [];
    if (points.length > 0) this.store.addStroke(makeStroke(points, this.liveHasPressure));
    this.invalidate();
  };

  private readonly onPointerCancel = (e: PointerEvent): void => {
    if (e.pointerId !== this.activePointer) return;
    this.activePointer = null;
    this.livePoints = [];
    this.invalidate();
  };

  // ---- Rendering ---------------------------------------------------------

  private ringPath(ring: Ring): Path2D {
    // Quadratic curves through edge midpoints: the same smoothing the font uses.
    const path = new Path2D();
    const n = ring.length;
    if (n < 3) return path;
    const [lx, ly] = ring[n - 1] as readonly [number, number];
    const [fx, fy] = ring[0] as readonly [number, number];
    path.moveTo((lx + fx) / 2, (ly + fy) / 2);
    for (let i = 0; i < n; i++) {
      const [cx, cy] = ring[i] as readonly [number, number];
      const [nx, ny] = ring[(i + 1) % n] as readonly [number, number];
      path.quadraticCurveTo(cx, cy, (cx + nx) / 2, (cy + ny) / 2);
    }
    path.closePath();
    return path;
  }

  private strokePath(stroke: Stroke, style: StyleSettings): Path2D {
    const key = styleKey(style);
    const cached = this.outlineCache.get(stroke);
    if (cached?.key === key) return cached.path;
    const path = this.ringPath(strokeOutline(stroke, style));
    this.outlineCache.set(stroke, { key, path });
    return path;
  }

  private draw(): void {
    const { ctx, size, dpr, palette } = this;
    const { project, current } = this.store.get();
    const scale = (size * dpr) / CELL_SIZE;
    const yFor = (fontY: number): number => (CELL_TOP - fontY) * scale;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = palette.paper;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    // Guides
    const labelSize = 13 * dpr;
    ctx.font = `500 ${labelSize}px Inter, system-ui, sans-serif`;
    ctx.textBaseline = 'bottom';
    for (const [name, y] of Object.entries(GUIDES) as [GuideName, number][]) {
      const py = Math.round(yFor(y)) + 0.5;
      const strong = name === 'baseline';
      ctx.strokeStyle = strong ? palette.guideStrong : palette.guide;
      ctx.lineWidth = (strong ? 2 : 1) * dpr;
      ctx.setLineDash(name === 'xHeight' ? [6 * dpr, 6 * dpr] : []);
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(this.canvas.width, py);
      ctx.stroke();
      if (name === 'baseline' || name === 'xHeight' || name === 'capHeight') {
        ctx.fillStyle = palette.label;
        ctx.fillText(GUIDE_LABELS[name], 10 * dpr, py - 4 * dpr);
      }
    }
    ctx.setLineDash([]);

    // Ghost of the target character, as a reference for size and shape.
    const capPx = (GUIDES.capHeight - GUIDES.baseline) * scale;
    ctx.fillStyle = palette.ghost;
    ctx.font = `${capPx / 0.68}px Georgia, 'Times New Roman', serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(charInfo(current)?.char ?? current, (size * dpr) / 2, yFor(GUIDES.baseline));
    ctx.textAlign = 'start';

    // Ink: committed strokes, then the stroke being drawn.
    ctx.setTransform(scale, 0, 0, -scale, 0, CELL_TOP * scale);
    ctx.fillStyle = palette.ink;
    for (const stroke of project.glyphs[current] ?? []) ctx.fill(this.strokePath(stroke, project.style));
    if (this.livePoints.length > 0) {
      const live: Stroke = { points: this.livePoints, hasPressure: this.liveHasPressure };
      ctx.fill(this.ringPath(strokeOutline(live, project.style)));
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    const count = project.glyphs[current]?.length ?? 0;
    this.canvas.setAttribute(
      'aria-label',
      `Drawing pad for “${current}”. ${count === 0 ? 'Empty' : `${count} stroke${count === 1 ? '' : 's'}`}.`,
    );
  }
}
