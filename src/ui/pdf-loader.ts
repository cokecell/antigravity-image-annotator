import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as pdfjsWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';

// Register in-thread worker handler BEFORE any PDFWorker runs.
// PDF.js checks `globalThis.pdfjsWorker.WorkerMessageHandler` and immediately uses
// its built-in loopback fake worker, avoiding `new Worker()` under strict CSP.
(globalThis as Record<string, unknown>).pdfjsWorker = pdfjsWorker;

export interface PdfDocumentHandle {
  doc: pdfjsLib.PDFDocumentProxy;
  numPages: number;
  destroy: () => Promise<void>;
}

export type PdfAssetFetcher = (
  kind: 'cMapUrl' | 'standardFontDataUrl',
  filename: string,
) => Promise<Uint8Array>;

const assetCache = new Map<string, Uint8Array>();

function createOfflineBinaryDataFactory(fetcher: PdfAssetFetcher) {
  return class McpBinaryDataFactory {
    cMapUrl: string | null;
    standardFontDataUrl: string | null;
    wasmUrl: string | null;

    constructor({
      cMapUrl = null,
      standardFontDataUrl = null,
      wasmUrl = null,
    }: {
      cMapUrl?: string | null;
      standardFontDataUrl?: string | null;
      wasmUrl?: string | null;
    }) {
      this.cMapUrl = cMapUrl;
      this.standardFontDataUrl = standardFontDataUrl;
      this.wasmUrl = wasmUrl;
    }

    async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
      if (kind !== 'cMapUrl' && kind !== 'standardFontDataUrl') {
        throw new Error(`Unsupported offline PDF asset kind: ${kind}`);
      }
      const cacheKey = `${kind}:${filename}`;
      const cached = assetCache.get(cacheKey);
      if (cached) {
        return cached.slice();
      }
      const bytes = await fetcher(kind, filename);
      assetCache.set(cacheKey, bytes);
      return bytes.slice();
    }
  };
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export async function openPdfDocument(
  bytes: Uint8Array,
  assetFetcher: PdfAssetFetcher | null,
): Promise<PdfDocumentHandle> {
  const opts: Record<string, unknown> = {
    data: bytes.slice(),
    useWorkerFetch: false,
    disableWorkerRendering: true,
    useWasm: false,
    useSystemFonts: true,
    verbosity: pdfjsLib.VerbosityLevel.ERRORS,
  };

  if (assetFetcher) {
    opts.cMapUrl = 'mcp://cmaps/';
    opts.cMapPacked = true;
    opts.standardFontDataUrl = 'mcp://standard_fonts/';
    opts.BinaryDataFactory = createOfflineBinaryDataFactory(assetFetcher);
  }

  const task = pdfjsLib.getDocument(opts as Parameters<typeof pdfjsLib.getDocument>[0]);
  const doc = await task.promise;
  return {
    doc,
    numPages: doc.numPages,
    destroy: async () => {
      try {
        await task.destroy();
      } catch {
        // ignore
      }
    },
  };
}

export async function renderPdfPageToDataUrl(
  pdfHandle: PdfDocumentHandle,
  pageNum: number,
  highDpi: boolean,
): Promise<{ dataUrl: string; width: number; height: number }> {
  const safePage = Math.max(1, Math.min(pdfHandle.numPages, Math.floor(pageNum)));
  const page = await pdfHandle.doc.getPage(safePage);
  const baseViewport = page.getViewport({ scale: 1 });

  // Adapt render scale for both A4 documents and huge A1 architectural/poster boards
  const longestBase = Math.max(1, baseViewport.width, baseViewport.height);
  const targetLongest = highDpi ? 3200 : 2200;
  const maxAllowed = 3600;
  let scale = targetLongest / longestBase;
  scale = Math.max(1.0, Math.min(highDpi ? 3.5 : 2.5, scale));
  if (longestBase * scale > maxAllowed) {
    scale = maxAllowed / longestBase;
  }

  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  // Paint crisp white paper background so vector/CAD PDFs never render transparent/black
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvas,
    canvasContext: ctx,
    viewport,
  }).promise;

  const dataUrl = canvas.toDataURL('image/png');
  const width = canvas.width;
  const height = canvas.height;
  // Release backing buffer promptly
  canvas.width = 1;
  canvas.height = 1;
  page.cleanup();

  return { dataUrl, width, height };
}
