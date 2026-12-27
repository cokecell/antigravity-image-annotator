import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SERVER_PATH = join(ROOT, 'dist', 'server.mjs');
const WORKSPACE_ROOT = dirname(ROOT);

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function createMcpClient(dataDir) {
  const child = spawn(process.execPath, [SERVER_PATH, `--data-dir=${dataDir}`], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let nextId = 1;
  let buffer = '';
  const pending = new Map();
  let stderr = '';

  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString('utf8');
  });

  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let nl;
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    }
  });

  const request = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Timeout waiting for ${method}. stderr: ${stderr}`));
      }, 15000);
      pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });

  const notify = (method, params = {}) => {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  };

  const close = () => {
    child.kill();
  };

  return { request, notify, close };
}

test('MCP App server: handshake, UI HTML, drag-drop path resolution, PDF chunking, CMap assets, and export', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'img-annot-test-'));
  const client = createMcpClient(dataDir);

  try {
    // 1. Initialize
    const init = await client.request('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '0.2.0' },
    });
    assert.equal(init.serverInfo.name, 'image-annotator');
    assert.ok(init.capabilities.resources);
    assert.ok(init.capabilities.tools);
    client.notify('notifications/initialized');

    // 2. Verify UI HTML resource (under 10 MiB, includes pdf.js bundle, no unreplaced tags)
    const resList = await client.request('resources/list');
    const uiRes = resList.resources.find((r) => r.uri === 'ui://image-annotator/app.html');
    assert.ok(uiRes);
    assert.equal(uiRes.mimeType, 'text/html;profile=mcp-app');

    const resRead = await client.request('resources/read', {
      uri: 'ui://image-annotator/app.html',
    });
    const html = resRead.contents[0].text;
    assert.ok(html.includes('<!DOCTYPE html>'));
    assert.ok(!html.includes('/*__INLINE_JS__*/'));
    assert.ok(!html.includes('/*__INLINE_CSS__*/'));
    assert.ok(html.includes('pdf-bar'), 'PDF navigation bar should be in HTML');
    const htmlBytes = Buffer.byteLength(html, 'utf8');
    assert.ok(htmlBytes < 10 * 1024 * 1024, `HTML must stay under 10 MiB (got ${htmlBytes})`);

    // 3. Verify tools & Antigravity entrypoints
    const toolsList = await client.request('tools/list');
    const openTool = toolsList.tools.find((t) => t.name === 'open_annotator');
    assert.ok(openTool);
    assert.equal(openTool._meta?.ui?.resourceUri, 'ui://image-annotator/app.html');
    const entrypoints = openTool._meta?.['com.google.antigravity/ui']?.entrypoints;
    assert.equal(entrypoints[0].type, 'aux_pane');
    assert.equal(entrypoints[0].hideFloatingComposer, true);
    assert.equal(entrypoints[1].type, 'global');

    // 4. Verify workspace listing finds BOTH images and PDFs
    const wsRes = await client.request('tools/call', {
      name: 'app_list_workspace_files',
      arguments: { dir: WORKSPACE_ROOT },
    });
    const wsFiles = wsRes.structuredContent.files;
    assert.ok(Array.isArray(wsFiles) && wsFiles.length > 0);
    const sampleImg = wsFiles.find((f) => f.kind === 'image');
    const samplePdf = wsFiles.find((f) => f.kind === 'pdf');
    assert.ok(sampleImg, 'Should discover workspace image files');
    assert.ok(samplePdf, 'Should discover workspace PDF files');

    // 5. Verify drag-and-drop file:// URL-encoded Chinese path & @relative path resolution!
    const encodedUri =
      'file:///' +
      sampleImg.path
        .replace(/\\/g, '/')
        .split('/')
        .map((seg, i) => (i === 0 && seg.endsWith(':') ? seg : encodeURIComponent(seg)))
        .join('/');

    const loadedByUri = await client.request('tools/call', {
      name: 'app_load_file',
      arguments: { filePath: encodedUri, workspaceDir: WORKSPACE_ROOT },
    });
    assert.equal(loadedByUri.structuredContent.ok, true);
    assert.equal(loadedByUri.structuredContent.kind, 'image');
    assert.equal(loadedByUri.structuredContent.name, sampleImg.name);

    const loadedByAtRel = await client.request('tools/call', {
      name: 'app_load_file',
      arguments: { filePath: `@${sampleImg.relPath}`, workspaceDir: WORKSPACE_ROOT },
    });
    assert.equal(loadedByAtRel.structuredContent.ok, true);
    assert.equal(loadedByAtRel.structuredContent.path, sampleImg.path);

    // Bare filename lookup across nested workspace subdirectories
    const loadedByBareName = await client.request('tools/call', {
      name: 'app_load_file',
      arguments: { filePath: sampleImg.name, workspaceDir: WORKSPACE_ROOT },
    });
    assert.equal(loadedByBareName.structuredContent.ok, true);
    assert.equal(loadedByBareName.structuredContent.name, sampleImg.name);

    // 6. Verify loading a real PDF (including chunked transfer if >5MB)
    const largePdf =
      wsFiles.find((f) => f.kind === 'pdf' && f.size > 5 * 1024 * 1024) || samplePdf;
    const loadedPdf = await client.request('tools/call', {
      name: 'app_load_file',
      arguments: { filePath: largePdf.path, workspaceDir: WORKSPACE_ROOT },
    });
    const pdfSc = loadedPdf.structuredContent;
    assert.equal(pdfSc.ok, true);
    assert.equal(pdfSc.kind, 'pdf');

    let pdfBytes;
    if (pdfSc.chunked) {
      const bufs = [];
      for (let i = 0; i < pdfSc.totalChunks; i++) {
        const ch = await client.request('tools/call', {
          name: 'app_read_file_chunk',
          arguments: {
            filePath: pdfSc.path,
            chunkIndex: i,
            chunkSize: pdfSc.chunkSize,
          },
        });
        assert.equal(ch.structuredContent.ok, true);
        bufs.push(Buffer.from(ch.structuredContent.base64, 'base64'));
      }
      pdfBytes = Buffer.concat(bufs);
    } else {
      pdfBytes = Buffer.from(pdfSc.base64, 'base64');
    }
    assert.equal(pdfBytes.length, statSync(largePdf.path).size);
    assert.equal(pdfBytes.subarray(0, 5).toString('ascii'), '%PDF-');

    // 7. Verify offline PDF CMap & standard font serving + path traversal protection
    const cmapRes = await client.request('tools/call', {
      name: 'app_read_pdf_asset',
      arguments: { kind: 'cMapUrl', filename: 'UniGB-UTF16-H.bcmap' },
    });
    assert.equal(cmapRes.structuredContent.ok, true);
    assert.ok(cmapRes.structuredContent.base64.length > 100);

    const stdFonts = readdirSync(join(ROOT, 'dist', 'pdf-assets', 'standard_fonts'));
    assert.ok(stdFonts.length > 0);
    const fontRes = await client.request('tools/call', {
      name: 'app_read_pdf_asset',
      arguments: { kind: 'standardFontDataUrl', filename: stdFonts[0] },
    });
    assert.equal(fontRes.structuredContent.ok, true);

    const traversalRes = await client.request('tools/call', {
      name: 'app_read_pdf_asset',
      arguments: { kind: 'cMapUrl', filename: '../../../package.json' },
    });
    assert.equal(traversalRes.isError, true);

    // 8. Verify PDF page export (clean page PNG + annotated PNG + source PDF metadata)
    const expRes = await client.request('tools/call', {
      name: 'app_export_annotation',
      arguments: {
        imageName: largePdf.name,
        sourcePdfPath: largePdf.path,
        pdfPage: 3,
        pdfTotalPages: 5,
        originalDataUrl: TINY_PNG,
        annotatedDataUrl: TINY_PNG,
        maskDataUrl: TINY_PNG,
        width: 2200,
        height: 1550,
        summaryNote: '调整平立面文字字号',
        annotations: [
          {
            num: 1,
            type: 'rect',
            color: '#ef4444',
            text: '此处尺寸标注重叠',
            bboxPct: { x: 15, y: 25, w: 20, h: 12 },
          },
        ],
      },
    });
    const exp = expRes.structuredContent;
    assert.equal(exp.ok, true);
    assert.ok(existsSync(exp.annotatedPath));
    assert.ok(existsSync(exp.originalPath));
    assert.ok(exp.originalPath.endsWith('page_3_original.png'));
    assert.ok(existsSync(exp.maskPath));
    assert.ok(exp.markdownSummary.includes('源 PDF 文件:'));
    assert.ok(exp.markdownSummary.includes('第 3 / 5 页'));
    assert.ok(exp.label.includes('P3'));

    // 9. Verify chunked blob staging for large uploads & exports + cleanup + path traversal guard
    const invalidBlobRes = await client.request('tools/call', {
      name: 'app_stage_blob_chunk',
      arguments: { blobId: '../escape', chunkIndex: 0, data: 'abc' },
    });
    assert.equal(invalidBlobRes.isError, true);

    const stagePayload = async (blobId, content) => {
      const mid = Math.ceil(content.length / 2);
      const c0 = await client.request('tools/call', {
        name: 'app_stage_blob_chunk',
        arguments: { blobId, chunkIndex: 0, data: content.slice(0, mid) },
      });
      assert.equal(c0.structuredContent.ok, true);
      const c1 = await client.request('tools/call', {
        name: 'app_stage_blob_chunk',
        arguments: { blobId, chunkIndex: 1, data: content.slice(mid) },
      });
      assert.equal(c1.structuredContent.ok, true);
    };

    await stagePayload('upload_chunked_1', TINY_PNG);
    const stagedUpload = await client.request('tools/call', {
      name: 'app_save_upload',
      arguments: { imageName: 'big_poster.png', blobId: 'upload_chunked_1' },
    });
    assert.equal(stagedUpload.structuredContent.ok, true);
    assert.ok(existsSync(stagedUpload.structuredContent.originalPath));

    await stagePayload('exp_orig_chunked_1', TINY_PNG);
    await stagePayload('exp_annot_chunked_1', TINY_PNG);
    await stagePayload('exp_mask_chunked_1', TINY_PNG);
    const stagedExport = await client.request('tools/call', {
      name: 'app_export_annotation',
      arguments: {
        imageName: '80x200cm_250DPI.pdf',
        sourcePdfPath: largePdf.path,
        pdfPage: 1,
        pdfTotalPages: 1,
        originalBlobId: 'exp_orig_chunked_1',
        annotatedBlobId: 'exp_annot_chunked_1',
        maskBlobId: 'exp_mask_chunked_1',
        width: 1440,
        height: 3600,
        annotations: [],
      },
    });
    assert.equal(stagedExport.structuredContent.ok, true);
    assert.ok(existsSync(stagedExport.structuredContent.annotatedPath));
    assert.ok(existsSync(stagedExport.structuredContent.originalPath));
    assert.ok(existsSync(stagedExport.structuredContent.maskPath));
    assert.equal(readdirSync(join(dataDir, '.staging')).length, 0, 'Staging blobs must be cleaned up');

    // 10. Regression test: single inline JSON-RPC message >10 MB must NOT crash StdioServerTransport
    const hugeBase64 = 'A'.repeat(11 * 1024 * 1024);
    const hugeDataUrl = `data:image/png;base64,${hugeBase64}`;
    const hugeRes = await client.request('tools/call', {
      name: 'app_export_annotation',
      arguments: {
        imageName: 'huge_inline_regression.png',
        annotatedDataUrl: hugeDataUrl,
        width: 1440,
        height: 3600,
        annotations: [],
      },
    });
    assert.equal(hugeRes.structuredContent.ok, true);
    assert.ok(existsSync(hugeRes.structuredContent.annotatedPath));

    // Verify server connection remains healthy after >10 MB message
    const pingSession = await client.request('tools/call', {
      name: 'app_get_last_session',
      arguments: {},
    });
    assert.ok(pingSession.structuredContent);

    // 11. Verify Multi-Image / Multi-Page Batch Packaging (v0.4.0)
    const batchId = 'batch_test_001';
    const bItem1 = await client.request('tools/call', {
      name: 'app_export_annotation',
      arguments: {
        imageName: sampleImg.name,
        originalPath: sampleImg.path,
        annotatedDataUrl: TINY_PNG,
        maskDataUrl: TINY_PNG,
        width: 1920,
        height: 1080,
        batchId,
        batchIndex: 1,
        annotations: [
          {
            num: 1,
            type: 'ellipse',
            color: '#ef4444',
            text: '压暗吊顶灯带',
            bboxPct: { x: 10, y: 12, w: 30, h: 15 },
          },
        ],
      },
    });
    assert.equal(bItem1.structuredContent.ok, true);
    assert.ok(existsSync(bItem1.structuredContent.annotatedPath));
    assert.ok(bItem1.structuredContent.exportDir.includes(batchId));

    const bItem2 = await client.request('tools/call', {
      name: 'app_export_annotation',
      arguments: {
        imageName: largePdf.name,
        sourcePdfPath: largePdf.path,
        pdfPage: 2,
        pdfTotalPages: 5,
        originalDataUrl: TINY_PNG,
        annotatedDataUrl: TINY_PNG,
        width: 2200,
        height: 1550,
        batchId,
        batchIndex: 2,
        annotations: [
          {
            num: 1,
            type: 'arrow',
            color: '#3b82f6',
            text: '放大标题字号',
            bboxPct: { x: 40, y: 20, w: 12, h: 10 },
            pointPct: { x: 52, y: 30 },
          },
          {
            num: 2,
            type: 'rect',
            color: '#f59e0b',
            text: '对齐图例边界',
            bboxPct: { x: 60, y: 70, w: 25, h: 18 },
          },
        ],
      },
    });
    assert.equal(bItem2.structuredContent.ok, true);
    assert.ok(existsSync(bItem2.structuredContent.annotatedPath));
    assert.ok(existsSync(bItem2.structuredContent.originalPath));

    const batchFinal = await client.request('tools/call', {
      name: 'app_finalize_batch',
      arguments: {
        batchId,
        globalSummaryNote: '统一保持暖色调与构图不变，按两张图编号分别修改',
        items: [
          {
            index: 1,
            imageName: sampleImg.name,
            width: 1920,
            height: 1080,
            originalPath: bItem1.structuredContent.originalPath,
            annotatedPath: bItem1.structuredContent.annotatedPath,
            maskPath: bItem1.structuredContent.maskPath,
            annotations: [
              {
                num: 1,
                type: 'ellipse',
                color: '#ef4444',
                text: '压暗吊顶灯带',
                bboxPct: { x: 10, y: 12, w: 30, h: 15 },
              },
            ],
          },
          {
            index: 2,
            imageName: largePdf.name,
            width: 2200,
            height: 1550,
            originalPath: bItem2.structuredContent.originalPath,
            sourcePdfPath: largePdf.path,
            pdfPage: 2,
            pdfTotalPages: 5,
            annotatedPath: bItem2.structuredContent.annotatedPath,
            annotations: [
              {
                num: 1,
                type: 'arrow',
                color: '#3b82f6',
                text: '放大标题字号',
                bboxPct: { x: 40, y: 20, w: 12, h: 10 },
                pointPct: { x: 52, y: 30 },
              },
              {
                num: 2,
                type: 'rect',
                color: '#f59e0b',
                text: '对齐图例边界',
                bboxPct: { x: 60, y: 70, w: 25, h: 18 },
              },
            ],
          },
        ],
      },
    });
    const bf = batchFinal.structuredContent;
    assert.equal(bf.ok, true);
    assert.equal(bf.itemCount, 2);
    assert.equal(bf.totalAnnotations, 3);
    assert.ok(existsSync(bf.jsonPath));
    assert.ok(existsSync(bf.markdownPath));
    assert.ok(bf.markdownSummary.includes('[Image Annotation Package] (Batch'));
    assert.ok(bf.markdownSummary.includes('## 图 1 / 2：'));
    assert.ok(bf.markdownSummary.includes('## 图 2 / 2：'));
    assert.ok(bf.markdownSummary.includes('统一保持暖色调与构图不变'));
    assert.ok(bf.label.includes('2项'));

    // 12. Verify language setting persistence & open_annotator filePaths array
    const saveLang = await client.request('tools/call', {
      name: 'app_save_settings',
      arguments: { lang: 'en' },
    });
    assert.equal(saveLang.structuredContent.ok, true);
    const openBatch = await client.request('tools/call', {
      name: 'open_annotator',
      arguments: { filePaths: [sampleImg.path, largePdf.path], workspaceDir: WORKSPACE_ROOT },
    });
    assert.equal(openBatch.structuredContent.savedLang, 'en');
    assert.equal(openBatch.structuredContent.initialImagePaths.length, 2);
  } finally {
    client.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
