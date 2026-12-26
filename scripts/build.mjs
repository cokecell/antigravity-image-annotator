import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DIST = join(ROOT, 'dist');
mkdirSync(DIST, { recursive: true });

// 1. Copy offline PDF.js CMap & standard font assets (zero network / CSP-safe CJK PDF support)
const pdfAssetsDest = join(DIST, 'pdf-assets');
for (const sub of ['cmaps', 'standard_fonts']) {
  const src = join(ROOT, 'node_modules', 'pdfjs-dist', sub);
  const dst = join(pdfAssetsDest, sub);
  if (existsSync(src)) {
    rmSync(dst, { recursive: true, force: true });
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(src, dst, { recursive: true });
  }
}

// 2. Bundle MCP server into a single self-contained ESM file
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
      "const require = __createRequire(import.meta.url);",
    ].join('\n'),
  },
});

// 3. Bundle MCP App UI (including offline pdfjs-dist main + in-thread worker) into single HTML
const uiBundle = await build({
  entryPoints: [join(ROOT, 'src/ui/main.ts')],
  bundle: true,
  write: false,
  platform: 'browser',
  target: 'es2022',
  format: 'iife',
  minify: true,
  define: {
    'process.env.NODE_ENV': '"production"',
  },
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

const htmlMb = (Buffer.byteLength(finalHtml, 'utf8') / (1024 * 1024)).toFixed(2);
console.log(`Built dist/server.mjs, dist/pdf-assets/*, and dist/app.html (${htmlMb} MB)`);
