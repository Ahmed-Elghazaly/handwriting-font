/**
 * Application state: a tiny observable store with explicit actions.
 *
 * State is immutable; every action produces a new state object and notifies
 * subscribers. Immutability is what makes the glyph cache work (unchanged
 * glyphs keep the same stroke array, so their outline is reused) and makes
 * undo/redo trivial (history entries are just old stroke arrays).
 */
import { CHARSET } from '../core/charset';
import { createProject, parseProject, serializeProject } from '../core/project';
import type { Project, Stroke, StyleSettings } from '../core/types';

export interface GlyphHistory {
  readonly past: readonly (readonly Stroke[])[];
  readonly future: readonly (readonly Stroke[])[];
}

export interface AppState {
  readonly project: Project;
  /** Character currently on the pad. */
  readonly current: string;
  /** Undo history per glyph, so undo never jumps to a letter you are not looking at. */
  readonly history: Readonly<Record<string, GlyphHistory>>;
}

export type Listener = (state: AppState, previous: AppState) => void;

const EMPTY_HISTORY: GlyphHistory = { past: [], future: [] };
const HISTORY_LIMIT = 100;
const NO_STROKES: readonly Stroke[] = [];

export class Store {
  private state: AppState;
  private readonly listeners = new Set<Listener>();

  constructor(project: Project) {
    this.state = { project, current: CHARSET[0]?.char ?? 'A', history: {} };
  }

  get(): AppState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private set(next: AppState): void {
    const previous = this.state;
    if (next === previous) return;
    this.state = next;
    for (const listener of this.listeners) listener(next, previous);
  }

  strokesFor(char: string): readonly Stroke[] {
    return this.state.project.glyphs[char] ?? NO_STROKES;
  }

  select(char: string): void {
    if (char !== this.state.current && CHARSET.some((c) => c.char === char)) {
      this.set({ ...this.state, current: char });
    }
  }

  /** Move through the character set; `step` is +1 or -1. Wraps around. */
  step(step: 1 | -1): void {
    const index = CHARSET.findIndex((c) => c.char === this.state.current);
    const next = CHARSET[(index + step + CHARSET.length) % CHARSET.length];
    if (next) this.select(next.char);
  }

  /** Jump to the next character with nothing drawn, if any. */
  nextEmpty(): boolean {
    const index = CHARSET.findIndex((c) => c.char === this.state.current);
    for (let i = 1; i <= CHARSET.length; i++) {
      const candidate = CHARSET[(index + i) % CHARSET.length];
      if (candidate && this.strokesFor(candidate.char).length === 0) {
        this.select(candidate.char);
        return true;
      }
    }
    return false;
  }

  private setGlyph(char: string, strokes: readonly Stroke[], history: GlyphHistory): void {
    const others = Object.entries(this.state.project.glyphs).filter(([key]) => key !== char);
    const glyphs = Object.fromEntries(strokes.length === 0 ? others : [...others, [char, strokes]]);
    this.set({
      ...this.state,
      project: { ...this.state.project, glyphs },
      history: { ...this.state.history, [char]: history },
    });
  }

  private record(char: string): GlyphHistory {
    const history = this.state.history[char] ?? EMPTY_HISTORY;
    return { past: [...history.past, this.strokesFor(char)].slice(-HISTORY_LIMIT), future: [] };
  }

  addStroke(stroke: Stroke): void {
    const char = this.state.current;
    this.setGlyph(char, [...this.strokesFor(char), stroke], this.record(char));
  }

  clearGlyph(): void {
    const char = this.state.current;
    if (this.strokesFor(char).length === 0) return;
    this.setGlyph(char, NO_STROKES, this.record(char));
  }

  canUndo(): boolean {
    return (this.state.history[this.state.current]?.past.length ?? 0) > 0;
  }

  canRedo(): boolean {
    return (this.state.history[this.state.current]?.future.length ?? 0) > 0;
  }

  undo(): void {
    const char = this.state.current;
    const history = this.state.history[char];
    const previous = history?.past[history.past.length - 1];
    if (!history || !previous) return;
    this.setGlyph(char, previous, {
      past: history.past.slice(0, -1),
      future: [this.strokesFor(char), ...history.future],
    });
  }

  redo(): void {
    const char = this.state.current;
    const history = this.state.history[char];
    const next = history?.future[0];
    if (!history || !next) return;
    this.setGlyph(char, next, { past: [...history.past, this.strokesFor(char)], future: history.future.slice(1) });
  }

  setStyle(patch: Partial<StyleSettings>): void {
    const style = { ...this.state.project.style, ...patch };
    this.set({ ...this.state, project: { ...this.state.project, style } });
  }

  setMeta(patch: Partial<Pick<Project, 'name' | 'designer'>>): void {
    this.set({ ...this.state, project: { ...this.state.project, ...patch } });
  }

  /** Keep editing the bundled sample as your own project. */
  adoptSample(): void {
    if (this.state.project.isSample) this.set({ ...this.state, project: { ...this.state.project, isSample: false } });
  }

  /** Replace the whole project (open file, start fresh). Clears undo history. */
  load(project: Project): void {
    this.set({ project, current: CHARSET[0]?.char ?? 'A', history: {} });
  }

  startFresh(): void {
    const { style } = this.state.project;
    this.load(createProject({ style }));
  }
}

/** localStorage persistence. Storage can be missing or full (private mode, sandboxed frames), so every call is guarded. */
export const STORAGE_KEY = 'scrawl.project.v1';

export function loadSavedProject(storage: Storage | null = safeStorage()): Project | null {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    return raw ? parseProject(JSON.parse(raw)) : null;
  } catch (error) {
    console.warn('Scrawl: ignoring unreadable saved project', error);
    return null;
  }
}

export function saveProject(project: Project, storage: Storage | null = safeStorage()): boolean {
  try {
    if (!storage) return false;
    storage.setItem(STORAGE_KEY, serializeProject(project));
    return true;
  } catch {
    return false;
  }
}

export function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
