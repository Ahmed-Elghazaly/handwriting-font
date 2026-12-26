/**
 * The hosted demo runs the single-file build inside a sandboxed iframe with a
 * strict content security policy. This test recreates that environment:
 * an opaque origin (`sandbox="allow-scripts"`, no same-origin, no forms, no
 * downloads), no network fetches, fonts only from data: or Google Fonts, and
 * a localStorage that throws. The app must still boot, preview its font and
 * accept drawing.
 */
import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { chromium, type Browser } from 'playwright';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com data:',
  'img-src data: blob:',
  "connect-src 'none'",
].join('; ');

let server: Server;
let browser: Browser;
let origin: string;

beforeAll(async () => {
  await build({ mode: 'single-file', logLevel: 'error' });
  const page = await readFile('dist-single/index.html');
  server = createServer((req, res) => {
    if (req.url === '/host') {
      res.setHeader('content-type', 'text/html');
      res.end(
        '<iframe id="app" sandbox="allow-scripts" src="/app" style="width:1200px;height:900px;border:0"></iframe>',
      );
      return;
    }
    if (req.url === '/app') {
      res.setHeader('content-type', 'text/html');
      res.setHeader('content-security-policy', CSP);
      res.end(page);
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    args: ['--no-sandbox'],
  });
});

afterAll(async () => {
  await browser.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('single-file build in a locked-down sandbox', () => {
  it('boots, previews the font and accepts drawing', async () => {
    const page = await browser.newPage({ viewport: { width: 1250, height: 950 } });
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto(`${origin}/host`);
    const frame = await (await page.waitForSelector('#app')).contentFrame();
    if (!frame) throw new Error('no frame');
    await frame.waitForSelector('html[data-font-ready="true"]', { state: 'attached' });

    const loaded = await frame.evaluate(() =>
      [...document.fonts].some((f) => f.family.startsWith('scrawl-live') && f.status === 'loaded'),
    );
    expect(loaded).toBe(true);

    // Dialogs must work without form submission.
    await frame.click('#start-fresh');
    await frame.click('#fresh-dialog button[value="fresh"]');
    await expect.poll(() => frame.textContent('#progress-text')).toBe('0 of 82 drawn');

    const box = await frame.locator('#pad').boundingBox();
    if (!box) throw new Error('pad not visible');
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.69, { steps: 15 });
    await page.mouse.up();
    await expect.poll(() => frame.getAttribute('.tile[data-char="A"]', 'data-state')).toBe('drawn');
    expect(errors).toEqual([]);
    await page.close();
  });
});
