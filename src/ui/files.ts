/**
 * Saving files from the browser.
 *
 * Two environments are supported:
 *  - A normal web page: a temporary object URL and an `<a download>` click.
 *  - Inside a sandboxed claude.ai artifact frame, where pages cannot start
 *    downloads themselves: the host's `downloads` capability shows the viewer
 *    a confirmation and saves the file for them.
 */

interface DownloadsCapability {
  save(request: { filename: string; data: Blob | ArrayBuffer | string }): Promise<{ status: string }>;
}

interface ClaudeHost {
  use(name: 'downloads'): Promise<DownloadsCapability | null>;
}

export type SaveOutcome = 'saved' | 'declined' | 'unavailable';

/** Resolved once at startup; `undefined` means we are not inside an artifact frame. */
let hostDownloads: Promise<DownloadsCapability | null> | undefined;

export function initFileSaving(): void {
  const host = (globalThis as { claude?: Partial<ClaudeHost> }).claude;
  if (host && typeof host.use === 'function') {
    hostDownloads = host.use('downloads').catch(() => null);
  }
}

/** True when saving is known to be impossible in this view (artifact without the capability). */
export async function savingUnavailable(): Promise<boolean> {
  return hostDownloads !== undefined && (await hostDownloads) === null;
}

export async function saveFile(filename: string, data: Blob): Promise<SaveOutcome> {
  if (hostDownloads) {
    const downloads = await hostDownloads;
    if (!downloads) return 'unavailable';
    try {
      await downloads.save({ filename, data });
      return 'saved';
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      return code === 'declined' || code === 'rate_limited' ? 'declined' : 'unavailable';
    }
  }
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  // Revoke on the next task so the download has started.
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return 'saved';
}

export function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000; // Avoid "too many arguments" on large fonts.
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

/** A ready-to-paste @font-face rule with the font embedded as a data URI. */
export function fontFaceCss(familyName: string, buffer: ArrayBuffer): string {
  const family = familyName.replace(/["\\]/g, '');
  return [
    '@font-face {',
    `  font-family: "${family}";`,
    `  src: url("data:font/otf;base64,${toBase64(buffer)}") format("opentype");`,
    '  font-weight: 400;',
    '  font-style: normal;',
    '  font-display: swap;',
    '}',
    '',
    `/* Use it: */`,
    `.handwritten { font-family: "${family}", cursive; }`,
  ].join('\n');
}

/** A filesystem-friendly name, e.g. "My Handwriting" → "My-Handwriting". */
export function fileSlug(name: string): string {
  return (
    name
      .trim()
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'handwriting'
  );
}
