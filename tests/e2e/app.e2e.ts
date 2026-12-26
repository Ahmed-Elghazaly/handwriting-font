/**
 * End-to-end tests: build the production bundle, serve it, and drive it in a
 * real Chromium with mouse and touch input. These prove the parts unit tests
 * cannot: pointer handling, the live FontFace preview, persistence and the
 * actual downloaded file.
 *
 * Chromium comes from Playwright (`npx playwright install chromium`), or set
 * CHROMIUM_PATH to use any Chrome/Chromium binary.
 */
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parse } from '../../src/core/opentype';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { build, preview, type PreviewServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let server: PreviewServer;
let browser: Browser;
let baseUrl: string;
const consoleErrors: string[] = [];

beforeAll(async () => {
  await build({ logLevel: 'error' });
  server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
  baseUrl = server.resolvedUrls?.local[0] ?? '';
  browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    args: ['--no-sandbox'],
  });
});

afterAll(async () => {
  await browser.close();
  await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
  expect(consoleErrors).toEqual([]);
});

async function open(
  options: Parameters<Browser['newContext']>[0] = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    acceptDownloads: true,
    ...options,
  });
  const page = await context.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => consoleErrors.push(e.message));
  await page.goto(baseUrl);
  await page.waitForSelector('html[data-font-ready="true"]');
  return { context, page };
}

/** Wait until the font has been rebuilt after a change. */
async function nextFont(page: Page, action: () => Promise<void>): Promise<void> {
  const before = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--user-font'));
  await action();
  await page.waitForFunction(
    (prev) => getComputedStyle(document.documentElement).getPropertyValue('--user-font') !== prev,
    before,
  );
}

/** Draw a polyline on the pad with the mouse; points are fractions of the pad size. */
async function drawMouse(page: Page, points: [number, number][]): Promise<void> {
  const box = await page.locator('#pad').boundingBox();
  if (!box) throw new Error('pad not visible');
  const [first, ...rest] = points.map(([x, y]) => [box.x + x * box.width, box.y + y * box.height] as const);
  if (!first) return;
  await page.mouse.move(first[0], first[1]);
  await page.mouse.down();
  for (const [x, y] of rest) await page.mouse.move(x, y, { steps: 12 });
  await page.mouse.up();
}

async function startFresh(page: Page): Promise<void> {
  await page.click('#start-fresh');
  await page.click('#fresh-dialog button[value="fresh"]');
  await expect.poll(() => page.textContent('#progress-text')).toBe('0 of 82 drawn');
}

/** Font bytes the app is currently previewing. */
async function currentFont(page: Page): Promise<ReturnType<typeof parse>> {
  const bytes = await page.evaluate(() => {
    const buffer = (window as unknown as { __scrawl: { getFont(): ArrayBuffer | null } }).__scrawl.getFont();
    return buffer ? Array.from(new Uint8Array(buffer)) : [];
  });
  return parse(new Uint8Array(bytes).buffer);
}

describe('first visit', () => {
  it('loads the sample hand and previews it with a real web font', async () => {
    const { context, page } = await open();
    expect(await page.textContent('#progress-text')).toBe('82 of 82 drawn');
    await expect.poll(() => page.isVisible('#sample-note')).toBe(true);
    const family = await page.evaluate(
      () => getComputedStyle(document.querySelector('#preview-text') as Element).fontFamily,
    );
    expect(family).toContain('scrawl-live-');
    const loaded = await page.evaluate(() =>
      [...document.fonts].some((f) => f.family.startsWith('scrawl-live') && f.status === 'loaded'),
    );
    expect(loaded).toBe(true);
    await context.close();
  });

  it('asks before drawing over the sample', async () => {
    const { context, page } = await open();
    await drawMouse(page, [
      [0.3, 0.3],
      [0.6, 0.6],
    ]);
    expect(await page.isVisible('#fresh-dialog')).toBe(true);
    await page.click('#fresh-dialog button[value="keep"]');
    await expect.poll(() => page.isVisible('#sample-note')).toBe(false);
    await context.close();
  });
});

describe('drawing', () => {
  it('turns mouse strokes into a glyph, with undo, redo and case fallback', async () => {
    const { context, page } = await open();
    await startFresh(page);

    await nextFont(page, () =>
      drawMouse(page, [
        [0.3, 0.69],
        [0.45, 0.16],
        [0.6, 0.69],
      ]),
    );
    await nextFont(page, () =>
      drawMouse(page, [
        [0.36, 0.5],
        [0.54, 0.5],
      ]),
    );

    expect(await page.getAttribute('.tile[data-char="A"]', 'data-state')).toBe('drawn');
    expect(await page.getAttribute('.tile[data-char="a"]', 'data-state')).toBe('fallback');
    expect(await page.textContent('#current-meta')).toBe('2 strokes');

    const font = await currentFont(page);
    expect(font.charToGlyph('A').name).toBe('A');
    expect(font.charToGlyph('a').name).toBe('A');

    await page.click('#undo');
    expect(await page.textContent('#current-meta')).toBe('1 stroke');
    await page.keyboard.press('Control+Shift+Z');
    expect(await page.textContent('#current-meta')).toBe('2 strokes');
    await context.close();
  });

  it('accepts touch input on a phone', async () => {
    const { context, page } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await startFresh(page);
    const box = await page.locator('#pad').boundingBox();
    if (!box) throw new Error('pad not visible');
    const cdp = await context.newCDPSession(page);
    const at = (x: number, y: number): { x: number; y: number }[] => [
      { x: box.x + x * box.width, y: box.y + y * box.height },
    ];
    await nextFont(page, async () => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0.5, 0.2) });
      for (let i = 1; i <= 20; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(0.5, 0.2 + i * 0.025) });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    });
    expect(await page.getAttribute('.tile[data-char="A"]', 'data-state')).toBe('drawn');
    // The page must not have scrolled while drawing.
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await context.close();
  });

  it('jumps to a character when you type it', async () => {
    const { context, page } = await open();
    await page.locator('body').press('g');
    expect(await page.textContent('#current-name')).toBe('Lowercase g');
    await page.keyboard.press('ArrowRight');
    expect(await page.textContent('#current-name')).toBe('Lowercase h');
    await context.close();
  });

  it('keeps your drawing after a reload', async () => {
    const { context, page } = await open();
    await startFresh(page);
    await nextFont(page, () =>
      drawMouse(page, [
        [0.5, 0.2],
        [0.5, 0.69],
      ]),
    );
    await page.waitForTimeout(600); // persistence is debounced
    await page.reload();
    await page.waitForSelector('html[data-font-ready="true"]');
    expect(await page.textContent('#progress-text')).toBe('1 of 82 drawn');
    await context.close();
  });
});

describe('export', () => {
  it('downloads an .otf that parses and maps every drawn character', async () => {
    const { context, page } = await open();
    await page.fill('#font-name', 'Test Hand');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#download-otf')]);
    expect(download.suggestedFilename()).toBe('Test-Hand.otf');
    const path = join(tmpdir(), `scrawl-e2e-${Date.now()}.otf`);
    await download.saveAs(path);
    const bytes = await readFile(path);
    const font = parse(new Uint8Array(bytes).buffer);
    expect(font.names.windows?.fontFamily?.en ?? font.names.unicode?.fontFamily?.en).toBe('Test Hand');
    for (const ch of 'AZaz09?&') expect(font.charToGlyph(ch).name).not.toBe('.notdef');
    await context.close();
  });

  it('saves a project file that opens again', async () => {
    const { context, page } = await open();
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save-project')]);
    const path = join(tmpdir(), `scrawl-e2e-${Date.now()}.scrawl.json`);
    await download.saveAs(path);
    await startFresh(page);
    await page.setInputFiles('#open-project', path);
    await expect.poll(() => page.textContent('#progress-text')).toBe('82 of 82 drawn');
    await context.close();
  });
});
