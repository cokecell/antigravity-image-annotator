import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as pdfjsWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const WORKSPACE_ROOT = dirname(ROOT);
const ASSETS_DIR = join(ROOT, 'dist', 'pdf-assets');

globalThis.pdfjsWorker = pdfjsWorker;

function createOfflineFactory() {
  return class TestBinaryDataFactory {
    constructor({ cMapUrl = null, standardFontDataUrl = null, wasmUrl = null } = {}) {
      this.cMapUrl = cMapUrl;
      this.standardFontDataUrl = standardFontDataUrl;
      this.wasmUrl = wasmUrl;
    }
    async fetch({ kind, filename }) {
      const sub = kind === 'cMapUrl' ? 'cmaps' : 'standard_fonts';
      const p = join(ASSETS_DIR, sub, filename);
      if (!existsSync(p)) {
        throw new Error(`Missing asset ${p}`);
      }
      return new Uint8Array(readFileSync(p));
    }
  };
}

test('pdfjs-dist legacy offline mode parses real Chinese multi-page CAD and A1 PDFs with zero network fetch', async () => {
  const candidates = [
    join(
      WORKSPACE_ROOT,
      '三草深化成果',
      '00_三草深化全园9点位终审总合集(概念+轴测+整层+全9点位27页).pdf',
    ),
    join(
      WORKSPACE_ROOT,
      '正式展览正图_A1竖版五联排_1比50终版',
      '00_甲南幼儿园A1竖版五联排正式正图_全套5页.pdf',
    ),
  ].filter((p) => existsSync(p));

  assert.ok(candidates.length > 0, 'Expected at least one real workspace PDF to test');

  const origFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error('CSP violation: fetch() must not be called in offline PDF mode');
  };

  try {
    for (const pdfPath of candidates) {
      const bytes = new Uint8Array(readFileSync(pdfPath));
      const task = pdfjsLib.getDocument({
        data: bytes,
        cMapUrl: 'mcp://cmaps/',
        cMapPacked: true,
        standardFontDataUrl: 'mcp://standard_fonts/',
        BinaryDataFactory: createOfflineFactory(),
        useWorkerFetch: false,
        disableWorkerRendering: true,
        useWasm: false,
        useSystemFonts: true,
        verbosity: pdfjsLib.VerbosityLevel.ERRORS,
      });

      const doc = await task.promise;
      assert.ok(doc.numPages >= 2, `${pdfPath} should have multiple pages (got ${doc.numPages})`);

      // Verify Page 1 and Page 2 viewport + operator list + text extraction
      for (const pageNum of [1, 2]) {
        const page = await doc.getPage(pageNum);
        const vp = page.getViewport({ scale: 1 });
        assert.ok(vp.width > 100 && vp.height > 100);
        const ops = await page.getOperatorList();
        assert.ok(ops.fnArray.length > 0, `Page ${pageNum} should produce draw operations`);
        await page.getTextContent();
        page.cleanup();
      }

      await task.destroy();
    }
    assert.equal(fetchCalled, false, 'PDF.js must never invoke global fetch() under strict CSP');
  } finally {
    globalThis.fetch = origFetch;
  }
});
