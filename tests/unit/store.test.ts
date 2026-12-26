import { describe, expect, it, vi } from 'vitest';

import { CHARSET } from '../../src/core/charset';
import { DEFAULT_STYLE, createProject } from '../../src/core/project';
import { STORAGE_KEY, Store, loadSavedProject, saveProject } from '../../src/ui/store';
import { line } from './helpers';

const fresh = (): Store => new Store(createProject());

describe('Store drawing actions', () => {
  it('adds strokes to the current glyph and notifies subscribers', () => {
    const store = fresh();
    const listener = vi.fn();
    store.subscribe(listener);
    store.addStroke(line(0, 0, 0, 100));
    expect(store.strokesFor('A')).toHaveLength(1);
    expect(listener).toHaveBeenCalledOnce();
  });

  it('undoes and redoes per glyph', () => {
    const store = fresh();
    store.addStroke(line(0, 0, 0, 100));
    store.addStroke(line(0, 0, 100, 0));
    store.undo();
    expect(store.strokesFor('A')).toHaveLength(1);
    expect(store.canRedo()).toBe(true);
    store.redo();
    expect(store.strokesFor('A')).toHaveLength(2);

    store.select('B');
    expect(store.canUndo()).toBe(false); // B has its own, empty history
    store.select('A');
    expect(store.canUndo()).toBe(true);
  });

  it('clears a glyph undoably and removes it from the project', () => {
    const store = fresh();
    store.addStroke(line(0, 0, 0, 100));
    store.clearGlyph();
    expect(store.get().project.glyphs.A).toBeUndefined();
    store.undo();
    expect(store.strokesFor('A')).toHaveLength(1);
  });

  it('drops the redo stack after a new stroke', () => {
    const store = fresh();
    store.addStroke(line(0, 0, 0, 100));
    store.undo();
    store.addStroke(line(0, 0, 50, 50));
    expect(store.canRedo()).toBe(false);
  });

  it('keeps unchanged glyph arrays identical so caches stay valid', () => {
    const store = fresh();
    store.addStroke(line(0, 0, 0, 100));
    const aStrokes = store.strokesFor('A');
    store.select('B');
    store.addStroke(line(0, 0, 0, 100));
    expect(store.strokesFor('A')).toBe(aStrokes);
  });
});

describe('Store navigation', () => {
  it('steps through the character set and wraps around', () => {
    const store = fresh();
    store.step(-1);
    expect(store.get().current).toBe(CHARSET.at(-1)?.char);
    store.step(1);
    expect(store.get().current).toBe('A');
  });

  it('jumps to the next empty character', () => {
    const store = fresh();
    store.addStroke(line(0, 0, 0, 100));
    store.select('B');
    store.addStroke(line(0, 0, 0, 100));
    store.select('A');
    expect(store.nextEmpty()).toBe(true);
    expect(store.get().current).toBe('C');
  });

  it('ignores characters outside the set', () => {
    const store = fresh();
    store.select('☃');
    expect(store.get().current).toBe('A');
  });
});

describe('Store project actions', () => {
  it('updates style and metadata immutably', () => {
    const store = fresh();
    const before = store.get().project;
    store.setStyle({ weight: 80 });
    store.setMeta({ name: 'Mine' });
    expect(store.get().project.style.weight).toBe(80);
    expect(store.get().project.name).toBe('Mine');
    expect(before.style.weight).toBe(DEFAULT_STYLE.weight);
  });

  it('starts fresh but keeps the pen settings', () => {
    const store = new Store(createProject({ isSample: true, glyphs: { A: [line(0, 0, 0, 1)] } }));
    store.setStyle({ weight: 70 });
    store.startFresh();
    expect(store.get().project.glyphs).toEqual({});
    expect(store.get().project.isSample).toBe(false);
    expect(store.get().project.style.weight).toBe(70);
  });
});

describe('persistence', () => {
  class MemoryStorage implements Storage {
    private data = new Map<string, string>();
    get length(): number {
      return this.data.size;
    }
    clear(): void {
      this.data.clear();
    }
    getItem(key: string): string | null {
      return this.data.get(key) ?? null;
    }
    key(index: number): string | null {
      return [...this.data.keys()][index] ?? null;
    }
    removeItem(key: string): void {
      this.data.delete(key);
    }
    setItem(key: string, value: string): void {
      this.data.set(key, value);
    }
  }

  it('saves and restores a project', () => {
    const storage = new MemoryStorage();
    const project = createProject({ name: 'Saved', glyphs: { A: [line(0, 0, 0, 100)] } });
    expect(saveProject(project, storage)).toBe(true);
    expect(loadSavedProject(storage)).toEqual(project);
  });

  it('survives corrupted or missing storage', () => {
    const storage = new MemoryStorage();
    storage.setItem(STORAGE_KEY, '{not json');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(loadSavedProject(storage)).toBeNull();
    expect(loadSavedProject(null)).toBeNull();
    expect(saveProject(createProject(), null)).toBe(false);
  });

  it('reports a full or blocked storage instead of throwing', () => {
    const storage = new MemoryStorage();
    storage.setItem = () => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    };
    expect(saveProject(createProject(), storage)).toBe(false);
  });
});

describe('adoptSample', () => {
  it('keeps the sample drawings but stops treating them as a sample', () => {
    const store = new Store(createProject({ isSample: true, glyphs: { A: [line(0, 0, 0, 1)] } }));
    store.select('B');
    store.adoptSample();
    expect(store.get().project.isSample).toBe(false);
    expect(store.get().project.glyphs.A).toHaveLength(1);
    expect(store.get().current).toBe('B');
  });
});
