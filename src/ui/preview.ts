/**
 * Live font preview through the CSS Font Loading API.
 *
 * Every rebuild is registered under a fresh family name and swapped in only
 * after it has loaded, so the preview never flashes the fallback font. The
 * old FontFace is then removed so memory stays flat while you draw.
 *
 * Loading the font this way is also a real-world check: the browser runs the
 * same sanitizer (OTS) on it that it runs on any web font, so a font the
 * preview can display is a font browsers accept.
 */
export class FontPreview {
  private generation = 0;
  private current: FontFace | null = null;

  constructor(private readonly root: HTMLElement = document.documentElement) {}

  /** Load `buffer` and point the `--user-font` CSS variable at it. Resolves false if the browser rejected the font. */
  async show(buffer: ArrayBuffer): Promise<boolean> {
    const generation = ++this.generation;
    const family = `scrawl-live-${generation}`;
    const face = new FontFace(family, buffer.slice(0), { display: 'block' });
    try {
      await face.load();
    } catch (error) {
      console.error('Scrawl: the browser rejected the generated font', error);
      return false;
    }
    if (generation !== this.generation) return true; // A newer build won the race.
    document.fonts.add(face);
    this.root.style.setProperty('--user-font', `"${family}"`);
    if (this.current) document.fonts.delete(this.current);
    this.current = face;
    return true;
  }

  get family(): string | null {
    return this.current?.family ?? null;
  }
}
