import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * Two build targets:
 *
 * - `vite build` (default): a normal static site with hashed, cacheable assets.
 * - `vite build --mode single-file`: one self-contained `index.html` with all
 *   JavaScript and CSS inlined. Sandboxed hosts (such as an embedded demo in an
 *   iframe with an opaque origin) cannot fetch sibling module scripts without
 *   CORS headers, but they can always run inline code.
 */
export default defineConfig(({ mode }) => {
  const singleFile = mode === 'single-file';
  return {
    // Relative asset URLs, so the build works from any sub-path or as static files.
    base: './',
    plugins: singleFile ? [viteSingleFile()] : [],
    build: {
      target: 'es2022',
      outDir: singleFile ? 'dist-single' : 'dist',
      sourcemap: !singleFile,
      // opentype.js is the bulk of the bundle; keep third-party code in its own cacheable chunk.
      ...(singleFile
        ? {}
        : {
            rolldownOptions: {
              output: { codeSplitting: { groups: [{ name: 'vendor', test: /node_modules/ }] } },
            },
          }),
    },
  };
});
