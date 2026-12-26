import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { AnnotatorStorage, hashKey } from './storage.js';

const APP_URI = 'ui://image-annotator/app.html';
const APP_MIME = 'text/html;profile=mcp-app';

function getCliArg(prefix: string): string | undefined {
  const hit = process.argv.find((arg) => arg.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA_DIR =
  getCliArg('--data-dir=') ||
  process.env.PLUGIN_DATA ||
  join(homedir(), '.gemini', 'antigravity', 'image-annotator-data');

const PDF_ASSETS_DIR = existsSync(join(HERE, 'pdf-assets'))
  ? join(HERE, 'pdf-assets')
  : join(HERE, '..', '..', 'dist', 'pdf-assets');

const storage = new AnnotatorStorage(DATA_DIR, PDF_ASSETS_DIR);

function resolveDefaultWorkspaceDir(): string {
  const envDir = process.env.ANTIGRAVITY_WORKSPACE_ROOT || process.env.WORKSPACE_ROOT;
  if (envDir && existsSync(envDir)) {
    return resolve(envDir);
  }

  const cwd = process.cwd();
  const normalized = cwd.replace(/\\/g, '/').toLowerCase();
  const homeNorm = homedir().replace(/\\/g, '/').toLowerCase();
  if (
    existsSync(cwd) &&
    normalized !== homeNorm &&
    !normalized.includes('/.gemini/config/plugins') &&
    !normalized.includes('/windows/system32')
  ) {
    return cwd;
  }

  return storage.loadRememberedWorkspaceDir();
}

function readAppHtml(): string {
  const candidates = [
    process.env.IMAGE_ANNOTATOR_HTML,
    join(HERE, 'app.html'),
    join(HERE, '..', '..', 'dist', 'app.html'),
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return readFileSync(candidate, 'utf8');
    }
  }
  throw new Error(`Cannot locate app.html. Checked: ${candidates.join(', ')}`);
}

const server = new McpServer(
  {
    name: 'image-annotator',
    version: '0.2.0',
  },
  {
    capabilities: {
      tools: {},
      resources: {},
    },
  },
);

// UI Resource served on demand with Antigravity MCP App MIME type
server.registerResource(
  'image-annotator-ui',
  APP_URI,
  {
    title: '图片 / PDF 标注画板',
    description: 'Interactive image & PDF annotation canvas for Google Antigravity',
    mimeType: APP_MIME,
    _meta: {
      ui: {
        prefersBorder: false,
      },
      'com.google.antigravity/ui': {
        scrollable: false,
      },
    },
  },
  async () => {
    const html = readAppHtml();
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: APP_MIME,
          text: html,
          _meta: {
            ui: {
              prefersBorder: false,
            },
            'com.google.antigravity/ui': {
              scrollable: false,
            },
          },
        },
      ],
    };
  },
);

// Primary model + entrypoint tool (aux_pane + global)
// Entrypoint launches call with `{}` — every argument MUST be optional.
server.registerTool(
  'open_annotator',
  {
    title: '打开图片 / PDF 标注画板',
    description:
      '打开交互式图片与 PDF 标注画板（支持拖入图片或 PDF、Ctrl+V 粘贴截图/路径或打开工作区文件，使用画笔圈选、方框、椭圆、箭头、①②③编号批注与涂抹蒙版，并一键附到输入框或发送给 AI）。',
    inputSchema: {
      imagePath: z
        .string()
        .optional()
        .describe('可选：直接载入画板的本地图片或 PDF 路径'),
      filePath: z
        .string()
        .optional()
        .describe('可选：imagePath 的别名，直接载入本地图片或 PDF 路径'),
      workspaceDir: z
        .string()
        .optional()
        .describe('可选：用于浏览图片与 PDF 列表的工作区目录路径'),
      prompt: z
        .string()
        .optional()
        .describe('可选：预填到画板底部的初始说明文字'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          {
            type: 'aux_pane',
            title: '图片标注',
            hideFloatingComposer: true,
          },
          {
            type: 'global',
            title: '图片标注',
          },
        ],
      },
    },
  },
  async (args) => {
    const requestedPath = args?.filePath || args?.imagePath;
    const initialImagePath =
      requestedPath && existsSync(requestedPath) ? resolve(requestedPath) : '';
    const workspaceDir =
      args?.workspaceDir && existsSync(args.workspaceDir)
        ? resolve(args.workspaceDir)
        : initialImagePath
          ? dirname(initialImagePath)
          : resolveDefaultWorkspaceDir();

    if (workspaceDir) {
      storage.saveRememberedWorkspaceDir(workspaceDir);
    }

    const lastSession = storage.loadLastSession();

    const textMsg = initialImagePath
      ? `已在标注画板中准备载入文件：${initialImagePath}。请在画板中圈点标注后点击「附到输入框」或「直接发送」。`
      : '已打开图片 / PDF 标注画板。可直接拖入图片或 PDF、按 Ctrl+V 粘贴截图/文件路径，或在「工作区」中选择文件开始标注。';

    return {
      content: [{ type: 'text', text: textMsg }],
      structuredContent: {
        initialImagePath,
        workspaceDir,
        prompt: args?.prompt ?? '',
        lastSession,
      },
    };
  },
);

// App-only tools (hidden from the model, called via app.callServerTool)
const APP_ONLY_META = {
  ui: {
    visibility: ['app'],
  },
};

server.registerTool(
  'app_list_workspace_files',
  {
    title: 'List workspace images and PDFs',
    description: 'Scan a local directory for supported images and PDF files',
    inputSchema: {
      dir: z.string().optional(),
      maxDepth: z.number().int().min(1).max(6).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const targetDir = args?.dir?.trim() || resolveDefaultWorkspaceDir();
    if (!targetDir) {
      return {
        content: [{ type: 'text', text: 'No workspace directory set' }],
        structuredContent: { rootDir: '', files: [] },
      };
    }
    const result = storage.listWorkspaceFiles(targetDir, args?.maxDepth ?? 4, 300);
    return {
      content: [{ type: 'text', text: `Found ${result.files.length} files` }],
      structuredContent: result,
    };
  },
);

// Backwards-compatible alias
server.registerTool(
  'app_list_workspace_images',
  {
    title: 'List workspace images (compat)',
    description: 'Scan a local directory for images and PDFs',
    inputSchema: {
      dir: z.string().optional(),
      maxDepth: z.number().int().min(1).max(6).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const targetDir = args?.dir?.trim() || resolveDefaultWorkspaceDir();
    if (!targetDir) {
      return {
        content: [{ type: 'text', text: 'No workspace directory set' }],
        structuredContent: { rootDir: '', images: [], files: [] },
      };
    }
    const result = storage.listWorkspaceFiles(targetDir, args?.maxDepth ?? 4, 300);
    return {
      content: [{ type: 'text', text: `Found ${result.files.length} files` }],
      structuredContent: { rootDir: result.rootDir, files: result.files, images: result.files },
    };
  },
);

server.registerTool(
  'app_load_file',
  {
    title: 'Load local image or PDF file',
    description: 'Read a local image or PDF file (inline or chunked) along with saved draft annotations',
    inputSchema: {
      filePath: z.string(),
      workspaceDir: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const wsDir = args.workspaceDir?.trim() || resolveDefaultWorkspaceDir();
      const loaded = storage.loadFile(args.filePath, wsDir);
      return {
        content: [{ type: 'text', text: `Loaded ${loaded.name}` }],
        structuredContent: { ok: true, ...loaded },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        isError: true,
        content: [{ type: 'text', text: message }],
        structuredContent: { ok: false, error: message },
      };
    }
  },
);

server.registerTool(
  'app_read_file_chunk',
  {
    title: 'Read binary file chunk',
    description: 'Read one base64 chunk of a large image or PDF file',
    inputSchema: {
      filePath: z.string(),
      chunkIndex: z.number().int().min(0),
      chunkSize: z.number().int().min(65536).max(8 * 1024 * 1024).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const chunk = storage.readFileChunk(args.filePath, args.chunkIndex, args.chunkSize);
      return {
        content: [{ type: 'text', text: `Chunk ${args.chunkIndex}` }],
        structuredContent: { ok: true, ...chunk },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        isError: true,
        content: [{ type: 'text', text: message }],
        structuredContent: { ok: false, error: message },
      };
    }
  },
);

server.registerTool(
  'app_read_pdf_asset',
  {
    title: 'Read offline PDF CMap or standard font asset',
    description: 'Serve bundled pdfjs-dist cmaps and standard_fonts over MCP without fetch()',
    inputSchema: {
      kind: z.enum(['cMapUrl', 'standardFontDataUrl']),
      filename: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const base64 = storage.readPdfAsset(args.kind, args.filename);
      return {
        content: [{ type: 'text', text: `Loaded ${args.filename}` }],
        structuredContent: { ok: true, base64 },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        isError: true,
        content: [{ type: 'text', text: message }],
        structuredContent: { ok: false, error: message },
      };
    }
  },
);

server.registerTool(
  'app_load_draft',
  {
    title: 'Load annotation draft by key',
    description: 'Load saved vector annotations for an image or a specific PDF page',
    inputSchema: {
      imageKey: z.string().optional(),
      sourcePath: z.string().optional(),
      pdfPage: z.number().int().min(1).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const key =
      args.imageKey ||
      (args.sourcePath
        ? hashKey(
            args.pdfPage
              ? `${resolve(args.sourcePath).toLowerCase()}#page=${args.pdfPage}`
              : resolve(args.sourcePath).toLowerCase(),
          )
        : '');
    const draft = key ? storage.loadDraft(key) : null;
    return {
      content: [{ type: 'text', text: draft ? 'Draft found' : 'No draft' }],
      structuredContent: { ok: true, imageKey: key, draft },
    };
  },
);

server.registerTool(
  'app_save_upload',
  {
    title: 'Save uploaded source image or PDF',
    description: 'Persist a dragged or pasted clean source file to plugin data storage',
    inputSchema: {
      imageName: z.string(),
      dataUrl: z.string(),
      mimeHint: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const saved = storage.saveUploadedSource(args.imageName, args.dataUrl, args.mimeHint);
      return {
        content: [{ type: 'text', text: `Saved ${saved.name}` }],
        structuredContent: { ok: true, ...saved },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        isError: true,
        content: [{ type: 'text', text: message }],
        structuredContent: { ok: false, error: message },
      };
    }
  },
);

const AnnotationItemSchema = z.object({
  id: z.string(),
  num: z.number(),
  type: z.enum(['pen', 'rect', 'ellipse', 'arrow', 'pin', 'text', 'mask']),
  color: z.string(),
  strokeWidth: z.number(),
  x: z.number().optional(),
  y: z.number().optional(),
  x2: z.number().optional(),
  y2: z.number().optional(),
  points: z.array(z.object({ x: z.number(), y: z.number() })).optional(),
  px: z.number().optional(),
  py: z.number().optional(),
  text: z.string(),
  showBadge: z.boolean().optional(),
});

server.registerTool(
  'app_save_draft',
  {
    title: 'Save annotation draft',
    description: 'Eagerly persist vector annotations to plugin data storage',
    inputSchema: {
      imageKey: z.string(),
      imageName: z.string(),
      originalPath: z.string().optional(),
      pdfPage: z.number().int().min(1).optional(),
      pdfTotalPages: z.number().int().min(1).optional(),
      width: z.number(),
      height: z.number(),
      annotations: z.array(AnnotationItemSchema),
      summaryNote: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const res = storage.saveDraft({
      version: 1,
      imageKey: args.imageKey,
      imageName: args.imageName,
      originalPath: args.originalPath,
      pdfPage: args.pdfPage,
      pdfTotalPages: args.pdfTotalPages,
      width: args.width,
      height: args.height,
      annotations: args.annotations,
      summaryNote: args.summaryNote,
      updatedAt: new Date().toISOString(),
    });
    return {
      content: [{ type: 'text', text: 'Draft saved' }],
      structuredContent: res,
    };
  },
);

const ExportAnnotationSummarySchema = z.object({
  num: z.number(),
  type: z.enum(['pen', 'rect', 'ellipse', 'arrow', 'pin', 'text', 'mask']),
  color: z.string(),
  text: z.string(),
  bboxPct: z.object({
    x: z.number(),
    y: z.number(),
    w: z.number(),
    h: z.number(),
  }),
  pointPct: z
    .object({
      x: z.number(),
      y: z.number(),
    })
    .optional(),
});

server.registerTool(
  'app_export_annotation',
  {
    title: 'Export annotation package',
    description: 'Save annotated PNG, clean original / PDF page PNG, optional mask PNG, and structured summary',
    inputSchema: {
      imageName: z.string(),
      originalPath: z.string().optional(),
      originalDataUrl: z.string().optional(),
      sourcePdfPath: z.string().optional(),
      pdfPage: z.number().int().min(1).optional(),
      pdfTotalPages: z.number().int().min(1).optional(),
      annotatedDataUrl: z.string(),
      maskDataUrl: z.string().optional(),
      width: z.number(),
      height: z.number(),
      annotations: z.array(ExportAnnotationSummarySchema),
      summaryNote: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const payload = storage.exportAnnotation(args);
      return {
        content: [{ type: 'text', text: payload.markdownSummary }],
        structuredContent: { ok: true, ...payload },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        isError: true,
        content: [{ type: 'text', text: message }],
        structuredContent: { ok: false, error: message },
      };
    }
  },
);

server.registerTool(
  'app_get_last_session',
  {
    title: 'Get last session metadata',
    description: 'Retrieve last active draft and default workspace directory',
    inputSchema: {},
    _meta: APP_ONLY_META,
  },
  async () => {
    const lastSession = storage.loadLastSession();
    const defaultWorkspaceDir = resolveDefaultWorkspaceDir();
    return {
      content: [{ type: 'text', text: 'Session loaded' }],
      structuredContent: {
        lastSession,
        defaultWorkspaceDir,
      },
    };
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[image-annotator] fatal error:', err);
  process.exit(1);
});
