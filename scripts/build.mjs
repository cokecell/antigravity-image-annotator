import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DIST = join(ROOT, 'dist');
mkdirSync(DIST, { recursive: true });

// 1. Bundle MCP server into a single self-contained ESM file (zero runtime node_modules needed)
await build({
  entryPoints: [join(ROOT, 'src/server/index.ts')],
  outfile: join(DIST, 'server.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  sourcemap: false,
  minify: false,
  banner: {
    js: [
      "import { createRequire as __createRequire } from 'node:module';",
      "const require = __createRequire(import.meta.url);"
    ].join('\n'),
  },
});

// 2. Bundle MCP App UI into an IIFE JS string, then inline CSS + JS into a single HTML file (CSP-safe)
const uiBundle = await build({
  entryPoints: [join(ROOT, 'src/ui/main.ts')],
  bundle: true,
  write: false,
  platform: 'browser',
  target: 'es2022',
  format: 'iife',
  minify: true,
});

const jsCode = uiBundle.outputFiles[0].text;
const cssCode = readFileSync(join(ROOT, 'src/ui/styles.css'), 'utf8');
const htmlTemplate = readFileSync(join(ROOT, 'src/ui/template.html'), 'utf8');

const safeJs = jsCode.replace(/<\/script>/gi, '<\\/script>');
const safeCss = cssCode.replace(/<\/style>/gi, '<\\/style>');

const finalHtml = htmlTemplate
  .replace('/*__INLINE_CSS__*/', () => safeCss)
  .replace('/*__INLINE_JS__*/', () => safeJs);

writeFileSync(join(DIST, 'app.html'), finalHtml, 'utf8');

const htmlKb = (Buffer.byteLength(finalHtml, 'utf8') / 1024).toFixed(1);
console.log(`Built dist/server.mjs and dist/app.html (${htmlKb} KB)`);
