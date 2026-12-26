import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SERVER_PATH = join(ROOT, 'dist', 'server.mjs');

// Tiny valid 1x1 red PNG as base64 data URL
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
      }, 8000);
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

test('MCP App server handshake, UI resource, tools, and export pipeline', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'img-annot-test-'));
  const client = createMcpClient(dataDir);

  try {
    // 1. Initialize
    const init = await client.request('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '0.1.0' },
    });
    assert.equal(init.serverInfo.name, 'image-annotator');
    assert.ok(init.capabilities.resources);
    assert.ok(init.capabilities.tools);
    client.notify('notifications/initialized');

    // 2. Verify UI resource
    const resList = await client.request('resources/list');
    const uiRes = resList.resources.find((r) => r.uri === 'ui://image-annotator/app.html');
    assert.ok(uiRes, 'ui://image-annotator/app.html should be listed');
    assert.equal(uiRes.mimeType, 'text/html;profile=mcp-app');

    const resRead = await client.request('resources/read', {
      uri: 'ui://image-annotator/app.html',
    });
    const html = resRead.contents[0].text;
    assert.ok(html.includes('<!DOCTYPE html>'));
    assert.ok(!html.includes('/*__INLINE_JS__*/'), 'JS placeholder must be replaced');
    assert.ok(!html.includes('/*__INLINE_CSS__*/'), 'CSS placeholder must be replaced');
    assert.ok(Buffer.byteLength(html, 'utf8') < 10 * 1024 * 1024, 'HTML under 10 MiB');

    // 3. Verify tools & Antigravity entrypoints
    const toolsList = await client.request('tools/list');
    const openTool = toolsList.tools.find((t) => t.name === 'open_annotator');
    assert.ok(openTool, 'open_annotator tool must exist');
    assert.equal(openTool._meta?.ui?.resourceUri, 'ui://image-annotator/app.html');
    const entrypoints = openTool._meta?.['com.google.antigravity/ui']?.entrypoints;
    assert.ok(Array.isArray(entrypoints) && entrypoints.length === 2);
    assert.equal(entrypoints[0].type, 'aux_pane');
    assert.equal(entrypoints[0].hideFloatingComposer, true);
    assert.equal(entrypoints[1].type, 'global');

    const exportTool = toolsList.tools.find((t) => t.name === 'app_export_annotation');
    assert.deepEqual(exportTool._meta?.ui?.visibility, ['app']);

    // 4. Call open_annotator with {} (entrypoint default)
    const openRes = await client.request('tools/call', {
      name: 'open_annotator',
      arguments: {},
    });
    assert.ok(!openRes.isError);
    assert.ok(openRes.structuredContent);

    // 5. Upload -> Draft -> Export (with Chinese filename + mask!)
    const uploadRes = await client.request('tools/call', {
      name: 'app_save_upload',
      arguments: {
        imageName: '01_入口正全景.png',
        dataUrl: TINY_PNG,
      },
    });
    assert.equal(uploadRes.structuredContent.ok, true);
    assert.ok(existsSync(uploadRes.structuredContent.originalPath));

    const draftRes = await client.request('tools/call', {
      name: 'app_save_draft',
      arguments: {
        imageKey: uploadRes.structuredContent.imageKey,
        imageName: '01_入口正全景.png',
        originalPath: uploadRes.structuredContent.originalPath,
        width: 1920,
        height: 1080,
        summaryNote: '保持整体光影不变',
        annotations: [
          {
            id: 'a1',
            num: 1,
            type: 'rect',
            color: '#ef4444',
            strokeWidth: 4,
            x: 100,
            y: 200,
            x2: 400,
            y2: 500,
            text: '换成浅原木材质',
          },
        ],
      },
    });
    assert.equal(draftRes.structuredContent.saved, true);

    const exportRes = await client.request('tools/call', {
      name: 'app_export_annotation',
      arguments: {
        imageName: '01_入口正全景.png',
        originalPath: uploadRes.structuredContent.originalPath,
        annotatedDataUrl: TINY_PNG,
        maskDataUrl: TINY_PNG,
        width: 1920,
        height: 1080,
        summaryNote: '保持整体光影不变',
        annotations: [
          {
            num: 1,
            type: 'rect',
            color: '#ef4444',
            text: '换成浅原木材质',
            bboxPct: { x: 10, y: 20, w: 15, h: 25 },
          },
        ],
      },
    });

    const exp = exportRes.structuredContent;
    assert.equal(exp.ok, true);
    assert.ok(existsSync(exp.annotatedPath));
    assert.ok(existsSync(exp.maskPath));
    assert.ok(existsSync(exp.jsonPath));
    assert.ok(existsSync(exp.markdownPath));
    assert.ok(exp.markdownSummary.includes('[Image Annotation Package]'));
    assert.ok(exp.markdownSummary.includes('① [矩形框'));
    assert.ok(exp.markdownSummary.includes('换成浅原木材质'));
  } finally {
    client.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
