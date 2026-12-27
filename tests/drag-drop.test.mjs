import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

// Load compiled TypeScript module via esbuild data URL for direct unit testing
const bundled = await build({
  entryPoints: [join(ROOT, 'src/shared/types.ts')],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
});
const mod = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`
);

test('normalizeDroppedPath handles Windows file URIs, percent-encoded Chinese, @mentions, and quotes', () => {
  assert.equal(
    mod.normalizeDroppedPath('file:///E:/%E5%9B%BE%E7%89%87/02%E5%A4%A7%E5%8E%85/01.png'),
    'E:/图片/02大厅/01.png',
  );
  assert.equal(
    mod.normalizeDroppedPath('"E:\\图片\\三草深化成果\\A-01_一层整层平面图.pdf"'),
    'E:\\图片\\三草深化成果\\A-01_一层整层平面图.pdf',
  );
  assert.equal(
    mod.normalizeDroppedPath('@02大厅_飞舟入庭_截图底图/01_入口正全景.png'),
    '02大厅_飞舟入庭_截图底图/01_入口正全景.png',
  );
});

test('extractPathFromDropPayloads extracts paths from all workspace, IDE, HTML, and custom MIME formats', () => {
  // 1. Internal workspace drawer
  assert.deepEqual(
    mod.extractPathFromDropPayloads({ customPath: 'E:\\图片\\a.pdf' }),
    { kind: 'path', value: 'E:\\图片\\a.pdf' },
  );

  // 2. Antigravity / VS Code ResourceURLs JSON array
  assert.deepEqual(
    mod.extractPathFromDropPayloads({
      resourceUrls: JSON.stringify(['file:///E:/%E5%9B%BE%E7%89%87/A-01.pdf']),
    }),
    { kind: 'path', value: 'E:/图片/A-01.pdf' },
  );

  // 3. text/uri-list with comments
  assert.deepEqual(
    mod.extractPathFromDropPayloads({
      uriList: '# comment\r\nfile:///E:/%E5%9B%BE%E7%89%87/01.png\r\n',
    }),
    { kind: 'path', value: 'E:/图片/01.png' },
  );

  // 4. Plain text @mention
  assert.deepEqual(
    mod.extractPathFromDropPayloads({
      plainText: '@正式展览正图/01_正图.pdf',
    }),
    { kind: 'path', value: '正式展览正图/01_正图.pdf' },
  );

  // 5. HTML img tag from chat thumbnail drag
  assert.deepEqual(
    mod.extractPathFromDropPayloads({
      html: '<img src="data:image/png;base64,AAAA" alt="preview" />',
    }),
    { kind: 'dataUrl', value: 'data:image/png;base64,AAAA' },
  );

  // 6. Proprietary unknown MIME type containing nested JSON path
  assert.deepEqual(
    mod.extractPathFromDropPayloads({
      extraEntries: {
        'application/x-antigravity-workspace-item': JSON.stringify({
          node: { absoluteUri: 'file:///E:/%E5%9B%BE%E7%89%87/%E6%B5%8B%E8%AF%95.pdf' },
        }),
      },
    }),
    { kind: 'path', value: 'E:/图片/测试.pdf' },
  );

  // 7. HTML link text containing only bare filename (when Chromium strips file:// across origins)
  assert.deepEqual(
    mod.extractPathFromDropPayloads({
      html: '<a class="file-link">甲南幼儿园_A1整体分析图_方案B样板.png</a>',
    }),
    { kind: 'path', value: '甲南幼儿园_A1整体分析图_方案B样板.png' },
  );
});

test('extractPathsFromDropPayloads extracts multiple paths from uri-list and ResourceURLs', () => {
  const fromUriList = mod.extractPathsFromDropPayloads({
    uriList:
      'file:///E:/%E5%9B%BE%E7%89%87/01.png\r\nfile:///E:/%E5%9B%BE%E7%89%87/02.png\r\nfile:///E:/%E5%9B%BE%E7%89%87/03.pdf\r\n',
  });
  assert.deepEqual(fromUriList, [
    { kind: 'path', value: 'E:/图片/01.png' },
    { kind: 'path', value: 'E:/图片/02.png' },
    { kind: 'path', value: 'E:/图片/03.pdf' },
  ]);

  const fromResourceUrls = mod.extractPathsFromDropPayloads({
    resourceUrls: JSON.stringify([
      'file:///E:/%E5%9B%BE%E7%89%87/a.png',
      'file:///E:/%E5%9B%BE%E7%89%87/b.png',
    ]),
  });
  assert.deepEqual(fromResourceUrls, [
    { kind: 'path', value: 'E:/图片/a.png' },
    { kind: 'path', value: 'E:/图片/b.png' },
  ]);
});
