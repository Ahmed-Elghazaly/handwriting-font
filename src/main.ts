/**
 * Entry point: builds the store, mounts the UI components and wires them to
 * the font compiler. All font logic lives in `src/core`; this file is glue.
 */
import './styles.css';

import { CHARSET, isSupportedChar, supportedCodePoints } from './core/charset';
import { buildFont, sanitizeFamilyName, type Coverage } from './core/font';
import { GlyphCache } from './core/glyph';
import {
  DEFAULT_STYLE,
  ProjectFormatError,
  STYLE_LIMITS,
  drawnCount,
  parseProject,
  serializeProject,
} from './core/project';
import type { GlyphOutline, Project, StyleSettings } from './core/types';
import { byId, debounce, h } from './ui/dom';
import { fileSlug, fontFaceCss, initFileSaving, saveFile, savingUnavailable } from './ui/files';
import { GlyphGrid, describeChar } from './ui/grid';
import { PipelineInspector } from './ui/inspector';
import { DrawingPad } from './ui/pad';
import { FontPreview } from './ui/preview';
import { Store, loadSavedProject, saveProject } from './ui/store';

initFileSaving();

// ---- State ---------------------------------------------------------------

// First visit: load the bundled sample hand (lazily, so returning users never download it).
const saved = loadSavedProject();
const initialProject = saved ?? parseProject((await import('./sample/sample-project.json')).default);
const store = new Store(initialProject);
const cache = new GlyphCache();
const preview = new FontPreview();
let coverage: ReadonlyMap<string, Coverage> = new Map();

/** The outline that renders for a character: its own drawing, or the other case's when borrowed. */
function outlineFor(char: string): GlyphOutline | null {
  const { project } = store.get();
  const own = project.glyphs[char];
  if (own && own.length > 0) return cache.get(own, project.style);
  const other = char === char.toUpperCase() ? char.toLowerCase() : char.toUpperCase();
  const borrowed = project.glyphs[other];
  return borrowed && borrowed.length > 0 ? cache.get(borrowed, project.style) : null;
}

// ---- Components ----------------------------------------------------------

const pad = new DrawingPad(byId<HTMLCanvasElement>('pad'), store);
const grid = new GlyphGrid(byId('glyph-grid'), store);
const inspector = new PipelineInspector(byId('stages'));

const toastEl = byId('toast');
let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(message: string): void {
  toastEl.textContent = message;
  toastEl.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 3200);
}

// ---- Font compilation ------------------------------------------------------

let lastBuffer: ArrayBuffer | null = null;

/**
 * Rebuild the font and hot-swap it into the page. Only glyphs whose strokes
 * changed are re-traced (see GlyphCache), so this stays fast while drawing.
 */
async function compile(): Promise<void> {
  const { project } = store.get();
  const started = performance.now();
  const built = buildFont(project, cache);
  coverage = built.coverage;
  lastBuffer = built.buffer;
  const ok = await preview.show(built.buffer);
  if (!ok) toast('Your browser could not load the font preview.');
  document.documentElement.dataset.fontMs = String(Math.round(performance.now() - started));
  document.documentElement.dataset.fontReady = 'true';
  renderCoverage();
}
const scheduleCompile = debounce(() => void compile(), 120);

// ---- Rendering -------------------------------------------------------------

const TOTAL = CHARSET.length;
const progressText = byId('progress-text');
const progressBar = byId('progress-bar');

function renderCoverage(): void {
  const { project } = store.get();
  grid.update(coverage, outlineFor);
  const drawn = drawnCount(project);
  progressText.textContent = `${drawn} of ${TOTAL} drawn`;
  progressBar.style.width = `${(drawn / TOTAL) * 100}%`;
  renderMissing();
  renderExportStatus();
  // Set the headings in the user's own font only once it covers them, so they never mix fonts mid-word.
  const heading = `${byId('hero-title').textContent}Scrawl`;
  const covered = Array.from(heading).every((ch) => /\s/.test(ch) || (coverage.get(ch) ?? 'missing') !== 'missing');
  document.documentElement.dataset.displayHand = covered ? 'user' : 'fallback';
}

function renderCurrent(): void {
  const { current, project } = store.get();
  const strokes = project.glyphs[current] ?? [];
  byId('current-char').textContent = current;
  byId('current-name').textContent = describeChar(current);
  const state = coverage.get(current);
  byId('current-meta').textContent =
    strokes.length > 0
      ? `${strokes.length} stroke${strokes.length === 1 ? '' : 's'}`
      : state === 'fallback'
        ? 'Using the other case for now'
        : 'Empty';
  byId('inspector-char').textContent = current;
  byId<HTMLButtonElement>('undo').disabled = !store.canUndo();
  byId<HTMLButtonElement>('redo').disabled = !store.canRedo();
  byId<HTMLButtonElement>('clear').disabled = strokes.length === 0;
}

const renderInspector = debounce(() => {
  const { current, project } = store.get();
  inspector.update(project.glyphs[current] ?? [], project.style);
}, 60);

const previewText = byId<HTMLTextAreaElement>('preview-text');
const missingEl = byId('missing');
const SUPPORTED = supportedCodePoints();

function renderMissing(): void {
  const seen = new Set<string>();
  const notDrawn: string[] = [];
  const unsupported: string[] = [];
  for (const ch of previewText.value) {
    if (/\s/.test(ch) || seen.has(ch)) continue;
    seen.add(ch);
    if (isSupportedChar(ch)) {
      if (coverage.get(ch) === 'missing') notDrawn.push(ch);
    } else if (!SUPPORTED.has(ch.codePointAt(0) ?? 0)) {
      unsupported.push(ch);
    }
  }
  missingEl.replaceChildren();
  if (notDrawn.length === 0 && unsupported.length === 0) {
    missingEl.textContent = 'Every character above is in your hand.';
    return;
  }
  if (notDrawn.length > 0) {
    missingEl.append('Not drawn yet: ');
    for (const ch of notDrawn.slice(0, 16)) {
      const button = h('button', {
        type: 'button',
        class: 'mini-chip',
        text: ch,
        'aria-label': `Draw ${describeChar(ch)}`,
      });
      button.addEventListener('click', () => store.select(ch));
      missingEl.append(button);
    }
  }
  if (unsupported.length > 0) {
    missingEl.append(
      h('span', { class: 'muted', text: ` Not in the character set: ${unsupported.slice(0, 8).join(' ')}` }),
    );
  }
}

function renderExportStatus(): void {
  const { project } = store.get();
  const drawn = drawnCount(project);
  const borrowed = [...coverage.values()].filter((c) => c === 'fallback').length;
  const status = byId('export-status');
  status.textContent =
    drawn === 0
      ? 'Draw at least one character to make a font.'
      : `${drawn} drawn${borrowed ? `, ${borrowed} borrowed from the other case` : ''}, ${TOTAL - drawn - borrowed} still empty.`;
  byId<HTMLButtonElement>('download-otf').disabled = drawn === 0;
  byId<HTMLButtonElement>('copy-css').disabled = drawn === 0;
}

// ---- Dialogs ---------------------------------------------------------------

// Dialog buttons close their dialog with their value. Plain buttons are used
// instead of <form method="dialog"> because sandboxed frames without
// allow-forms silently block form submission, including dialog forms.
for (const button of document.querySelectorAll<HTMLButtonElement>('dialog [data-close]')) {
  button.addEventListener('click', () => button.closest('dialog')?.close(button.value));
}

// ---- Sample mode ---------------------------------------------------------

const sampleNote = byId('sample-note');
const freshDialog = byId<HTMLDialogElement>('fresh-dialog');

function renderSampleNote(): void {
  sampleNote.hidden = !store.get().project.isSample;
}

pad.onStrokeStart = () => {
  if (!store.get().project.isSample) return true;
  freshDialog.showModal();
  return false;
};

freshDialog.addEventListener('close', () => {
  if (freshDialog.returnValue === 'fresh') {
    store.startFresh();
    toast('Blank page ready. Start with A.');
  } else if (freshDialog.returnValue === 'keep') {
    // Editing the sample is fine; stop asking.
    store.adoptSample();
  }
  freshDialog.returnValue = '';
});

byId('start-fresh').addEventListener('click', () => freshDialog.showModal());

// ---- Pad controls --------------------------------------------------------

byId('prev').addEventListener('click', () => store.step(-1));
byId('next').addEventListener('click', () => store.step(1));
byId('undo').addEventListener('click', () => store.undo());
byId('redo').addEventListener('click', () => store.redo());
byId('clear').addEventListener('click', () => store.clearGlyph());
byId('next-empty').addEventListener('click', () => {
  if (!store.nextEmpty()) toast('Every character is drawn. Time to download your font!');
});

const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

document.addEventListener('keydown', (e) => {
  if (isTyping(e.target) || document.querySelector('dialog[open]')) return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) store.redo();
    else store.undo();
  } else if (mod && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    store.redo();
  } else if (mod || e.altKey) {
    return;
  } else if (e.key === 'ArrowRight') {
    store.step(1);
  } else if (e.key === 'ArrowLeft') {
    store.step(-1);
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    store.clearGlyph();
  } else if (e.key.length === 1 && isSupportedChar(e.key)) {
    store.select(e.key);
  }
});

// ---- Preview controls ----------------------------------------------------

const PRESETS: readonly { label: string; text: string }[] = [
  { label: 'Note', text: 'Dear diary, the quick brown fox jumps over the lazy dog. 12 tiny planets!' },
  { label: 'Pangram', text: 'Sphinx of black quartz, judge my vow.' },
  { label: 'Alphabet', text: 'ABCDEFGHIJKLM NOPQRSTUVWXYZ\nabcdefghijklm nopqrstuvwxyz\n0123456789 .,!?&@#' },
  { label: 'Card', text: 'Happy birthday!\nWishing you a year full of good things. x' },
];
const presets = byId('preview-presets');
for (const preset of PRESETS) {
  const button = h('button', { type: 'button', class: 'chip', text: preset.label });
  button.addEventListener('click', () => {
    previewText.value = preset.text;
    renderMissing();
  });
  presets.append(button);
}
previewText.addEventListener('input', debounce(renderMissing, 150));

const sizeInput = byId<HTMLInputElement>('preview-size');
if (matchMedia('(max-width: 600px)').matches) sizeInput.value = '38';
const applySize = (): void => document.documentElement.style.setProperty('--preview-size', `${sizeInput.value}px`);
sizeInput.addEventListener('input', applySize);
applySize();

// ---- Style controls ------------------------------------------------------

type NumericStyleKey = keyof typeof STYLE_LIMITS;
const CONTROLS: readonly { key: NumericStyleKey; label: string; format: (v: number) => string }[] = [
  { key: 'weight', label: 'Pen weight', format: (v) => `${Math.round(v)}` },
  { key: 'thinning', label: 'Pressure effect', format: (v) => `${Math.round(v * 100)}%` },
  { key: 'streamline', label: 'Steadiness', format: (v) => `${Math.round(v * 100)}%` },
  { key: 'smoothing', label: 'Edge smoothing', format: (v) => `${Math.round(v * 100)}%` },
  { key: 'letterSpacing', label: 'Letter spacing', format: (v) => `${Math.round(v)}` },
  { key: 'wordSpacing', label: 'Word spacing', format: (v) => `${Math.round(v)}` },
];
const controlsEl = byId('style-controls');
const controlInputs = new Map<NumericStyleKey, { input: HTMLInputElement; output: HTMLOutputElement }>();
const commitStyle = debounce((patch: Partial<StyleSettings>) => store.setStyle(patch), 90);

for (const control of CONTROLS) {
  const limits = STYLE_LIMITS[control.key];
  const id = `style-${control.key}`;
  const input = h('input', { id, type: 'range', min: limits.min, max: limits.max, step: limits.step });
  const output = h('output', { for: id, class: 'value' });
  controlsEl.append(h('div', { class: 'control' }, [h('label', { for: id, text: control.label }), output, input]));
  input.addEventListener('input', () => {
    output.textContent = control.format(Number(input.value));
    commitStyle({ [control.key]: Number(input.value) });
  });
  controlInputs.set(control.key, { input, output });
}

const caseFallback = byId<HTMLInputElement>('case-fallback');
caseFallback.addEventListener('change', () => store.setStyle({ caseFallback: caseFallback.checked }));
byId('reset-style').addEventListener('click', () => store.setStyle(DEFAULT_STYLE));

function renderStyle(style: StyleSettings): void {
  for (const control of CONTROLS) {
    const entry = controlInputs.get(control.key);
    if (!entry) continue;
    if (document.activeElement !== entry.input) entry.input.value = String(style[control.key]);
    entry.output.textContent = control.format(style[control.key]);
  }
  caseFallback.checked = style.caseFallback;
}

// ---- Export --------------------------------------------------------------

const nameInput = byId<HTMLInputElement>('font-name');
const designerInput = byId<HTMLInputElement>('font-designer');
nameInput.addEventListener('input', () => store.setMeta({ name: nameInput.value }));
designerInput.addEventListener('input', () => store.setMeta({ designer: designerInput.value }));

function renderMeta(project: Project): void {
  if (document.activeElement !== nameInput) nameInput.value = project.name;
  if (document.activeElement !== designerInput) designerInput.value = project.designer;
}

function reportSave(outcome: Awaited<ReturnType<typeof saveFile>>, what: string): void {
  if (outcome === 'saved') toast(`${what} saved.`);
  else if (outcome === 'declined') toast('Nothing was saved.');
  else toast('Saving files is not available in this view.');
}

byId('download-otf').addEventListener('click', () => {
  const { project } = store.get();
  const built = buildFont(project, cache);
  const filename = `${fileSlug(built.familyName)}.otf`;
  void saveFile(filename, new Blob([built.buffer], { type: 'font/otf' })).then((outcome) =>
    reportSave(outcome, filename),
  );
});

byId('copy-css').addEventListener('click', () => {
  const { project } = store.get();
  const built = buildFont(project, cache);
  const css = fontFaceCss(sanitizeFamilyName(project.name), built.buffer);
  const fallback = (): void => {
    const output = byId<HTMLTextAreaElement>('css-output');
    output.value = css;
    byId<HTMLDialogElement>('css-dialog').showModal();
    output.select();
  };
  if (!('clipboard' in navigator)) {
    fallback();
    return;
  }
  navigator.clipboard.writeText(css).then(() => toast('CSS copied. Paste it into your stylesheet.'), fallback);
});

byId('save-project').addEventListener('click', () => {
  const { project } = store.get();
  const filename = `${fileSlug(sanitizeFamilyName(project.name))}.scrawl.json`;
  void saveFile(filename, new Blob([serializeProject(project)], { type: 'application/json' })).then((outcome) =>
    reportSave(outcome, filename),
  );
});

const openInput = byId<HTMLInputElement>('open-project');
async function openProjectFile(): Promise<void> {
  const file = openInput.files?.[0];
  openInput.value = '';
  if (!file) return;
  try {
    const project = parseProject(JSON.parse(await file.text()));
    store.load({ ...project, isSample: false });
    toast(`Opened ${file.name}.`);
  } catch (error) {
    toast(
      error instanceof ProjectFormatError
        ? `That file could not be opened: ${error.message}.`
        : 'That is not a Scrawl project file.',
    );
  }
}
openInput.addEventListener('change', () => void openProjectFile());

void savingUnavailable().then((unavailable) => {
  if (!unavailable) return;
  for (const id of ['download-otf', 'save-project']) byId<HTMLButtonElement>(id).hidden = true;
  byId('export-status').after(
    h('p', {
      class: 'export-note',
      text: 'Downloads are switched off in this view. Copy the CSS, or open Scrawl in its own tab to download the .otf file.',
    }),
  );
});

// ---- Wiring --------------------------------------------------------------

let warnedStorage = false;
const persist = debounce((project: Project) => {
  if (saveProject(project) || warnedStorage) return;
  warnedStorage = true;
  console.info('Scrawl: progress is not being saved on this device (storage unavailable).');
}, 400);

store.subscribe((state, previous) => {
  const { project } = state;
  const glyphsChanged = project.glyphs !== previous.project.glyphs;
  const styleChanged = project.style !== previous.project.style;
  if (glyphsChanged || styleChanged || project.name !== previous.project.name) scheduleCompile();
  if (styleChanged) renderStyle(project.style);
  if (project !== previous.project) {
    persist(project);
    renderMeta(project);
    renderSampleNote();
  }
  if (state.current !== previous.current || glyphsChanged) grid.update(coverage, outlineFor);
  if (state.current !== previous.current || glyphsChanged || styleChanged) renderInspector();
  renderCurrent();
});

// Re-read canvas colours when the theme changes (system setting or the host's data-theme).
new MutationObserver(() => pad.refreshTheme()).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['data-theme'],
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => pad.refreshTheme());

// Initial render
const initial = store.get();
renderStyle(initial.project.style);
renderMeta(initial.project);
renderSampleNote();
renderCurrent();
renderInspector();
void compile();

// Expose a tiny, read-only hook for end-to-end tests.
Object.defineProperty(window, '__scrawl', {
  value: Object.freeze({ getProject: () => store.get().project, getFont: () => lastBuffer?.slice(0) ?? null }),
});
