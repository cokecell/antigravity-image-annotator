import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import type {
  DraftState,
  ExportAnnotationSummary,
  ExportResultPayload,
  WorkspaceImageEntry,
} from '../shared/types.js';

export const IMAGE_MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
};

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  '.gemini',
  '.venv',
  '__pycache__',
  'dist',
  'build',
  '.next',
  '.turbo',
  'target',
  '.annotations',
  'antigravity-image-annotator',
]);

const CIRCLED_NUMS = [
  '①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩',
  '⑪', '⑫', '⑬', '⑭', '⑮', '⑯', '⑰', '⑱', '⑲', '⑳',
];

const TYPE_LABEL_ZH: Record<string, string> = {
  pen: '圈选/手绘',
  rect: '矩形框',
  ellipse: '椭圆圈选',
  arrow: '箭头指向',
  pin: '编号标记',
  text: '文字批注',
  mask: '涂抹重绘蒙版',
};

export function formatCircledNumber(num: number): string {
  if (num >= 1 && num <= CIRCLED_NUMS.length) return CIRCLED_NUMS[num - 1];
  return `#${num}`;
}

export function hashKey(input: string): string {
  return createHash('sha1').update(input).digest('hex').slice(0, 16);
}

function sanitizeSlug(name: string): string {
  const base = basename(name, extname(name))
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 48);
  return base || 'image';
}

function parseDataUrl(dataUrl: string): { mime: string; ext: string; buffer: Buffer } {
  const match = /^data:([^;,]+);base64,(.+)$/s.exec(dataUrl);
  if (!match) {
    throw new Error('Invalid base64 data URL');
  }
  const mime = match[1].toLowerCase();
  const extMap: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'image/bmp': '.bmp',
  };
  return {
    mime,
    ext: extMap[mime] ?? '.png',
    buffer: Buffer.from(match[2], 'base64'),
  };
}

export class AnnotatorStorage {
  readonly dataDir: string;
  readonly draftsDir: string;
  readonly uploadsDir: string;
  readonly exportsDir: string;

  constructor(dataDir: string) {
    this.dataDir = resolve(dataDir);
    this.draftsDir = join(this.dataDir, 'drafts');
    this.uploadsDir = join(this.dataDir, 'uploads');
    this.exportsDir = join(this.dataDir, 'exports');
    this.ensureDirs();
  }

  private ensureDirs(): void {
    for (const dir of [this.dataDir, this.draftsDir, this.uploadsDir, this.exportsDir]) {
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
    }
  }

  listWorkspaceImages(
    rootDir: string,
    maxDepth = 3,
    maxFiles = 120,
  ): { rootDir: string; images: WorkspaceImageEntry[] } {
    const resolvedRoot = resolve(rootDir);
    if (!existsSync(resolvedRoot)) {
      return { rootDir: resolvedRoot, images: [] };
    }

    const images: WorkspaceImageEntry[] = [];
    const walk = (dir: string, depth: number) => {
      if (depth > maxDepth || images.length >= maxFiles) return;
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        if (images.length >= maxFiles) break;
        const name = entry.name;
        if (name.startsWith('.') || IGNORED_DIRS.has(name)) continue;

        const fullPath = join(dir, name);
        if (entry.isDirectory()) {
          walk(fullPath, depth + 1);
          continue;
        }
        const ext = extname(name).toLowerCase();
        if (!IMAGE_MIME_MAP[ext]) continue;

        try {
          const st = statSync(fullPath);
          const relPath = relative(resolvedRoot, fullPath);
          const parentFolder = dirname(relPath);
          images.push({
            path: fullPath,
            relPath,
            name,
            folder: parentFolder === '.' ? '' : parentFolder,
            size: st.size,
            mtimeMs: st.mtimeMs,
          });
        } catch {
          // ignore unreadable entry
        }
      }
    };

    walk(resolvedRoot, 0);
    images.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return { rootDir: resolvedRoot, images };
  }

  loadImageFile(imagePath: string): {
    path: string;
    name: string;
    mime: string;
    size: number;
    dataUrl: string;
    imageKey: string;
    draft: DraftState | null;
  } {
    const fullPath = resolve(imagePath);
    if (!existsSync(fullPath)) {
      throw new Error(`找不到图片文件: ${fullPath}`);
    }
    const st = statSync(fullPath);
    if (!st.isFile()) {
      throw new Error(`目标不是文件: ${fullPath}`);
    }
    const maxBytes = 35 * 1024 * 1024;
    if (st.size > maxBytes) {
      throw new Error(`图片超过 35MB 限制 (${(st.size / (1024 * 1024)).toFixed(1)} MB)`);
    }
    const ext = extname(fullPath).toLowerCase();
    const mime = IMAGE_MIME_MAP[ext];
    if (!mime) {
      throw new Error(`不支持的图片格式: ${ext || '(无扩展名)'}`);
    }
    const buf = readFileSync(fullPath);
    const dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
    const imageKey = hashKey(fullPath.toLowerCase());
    const draft = this.loadDraft(imageKey);
    return {
      path: fullPath,
      name: basename(fullPath),
      mime,
      size: st.size,
      dataUrl,
      imageKey,
      draft,
    };
  }

  saveUploadedSource(imageName: string, dataUrl: string): {
    originalPath: string;
    imageKey: string;
    name: string;
    size: number;
  } {
    this.ensureDirs();
    const { ext, buffer } = parseDataUrl(dataUrl);
    const contentHash = createHash('sha1').update(buffer).digest('hex').slice(0, 12);
    const slug = sanitizeSlug(imageName);
    const fileName = `${slug}_${contentHash}${ext}`;
    const originalPath = join(this.uploadsDir, fileName);
    if (!existsSync(originalPath)) {
      writeFileSync(originalPath, buffer);
    }
    return {
      originalPath,
      imageKey: hashKey(originalPath.toLowerCase()),
      name: imageName || fileName,
      size: buffer.length,
    };
  }

  saveDraft(draft: DraftState): { saved: true; imageKey: string; updatedAt: string } {
    this.ensureDirs();
    const safeKey = draft.imageKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'default';
    const updatedAt = new Date().toISOString();
    const payload: DraftState = { ...draft, version: 1, imageKey: safeKey, updatedAt };
    writeFileSync(join(this.draftsDir, `${safeKey}.json`), JSON.stringify(payload, null, 2), 'utf8');
    writeFileSync(
      join(this.draftsDir, 'last-session.json'),
      JSON.stringify(
        {
          imageKey: safeKey,
          originalPath: payload.originalPath,
          imageName: payload.imageName,
          updatedAt,
        },
        null,
        2,
      ),
      'utf8',
    );
    return { saved: true, imageKey: safeKey, updatedAt };
  }

  loadDraft(imageKey: string): DraftState | null {
    const safeKey = imageKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    const p = join(this.draftsDir, `${safeKey}.json`);
    if (!existsSync(p)) return null;
    try {
      return JSON.parse(readFileSync(p, 'utf8')) as DraftState;
    } catch {
      return null;
    }
  }

  loadLastSession(): {
    originalPath?: string;
    imageName?: string;
    imageKey?: string;
    updatedAt?: string;
  } | null {
    const p = join(this.draftsDir, 'last-session.json');
    if (!existsSync(p)) return null;
    try {
      const data = JSON.parse(readFileSync(p, 'utf8')) as {
        imageKey?: string;
        originalPath?: string;
        imageName?: string;
        updatedAt?: string;
      };
      if (data.originalPath && !existsSync(data.originalPath)) {
        return null;
      }
      return data;
    } catch {
      return null;
    }
  }

  exportAnnotation(params: {
    imageName: string;
    originalPath?: string;
    originalDataUrl?: string;
    annotatedDataUrl: string;
    maskDataUrl?: string;
    width: number;
    height: number;
    annotations: ExportAnnotationSummary[];
    summaryNote?: string;
  }): ExportResultPayload {
    this.ensureDirs();

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp =
      `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_` +
      `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const slug = sanitizeSlug(params.imageName);
    const exportId = `${stamp}_${slug}`;
    const exportDir = join(this.exportsDir, exportId);
    mkdirSync(exportDir, { recursive: true });

    // 1. Resolve or save clean original image (never modifies user's file)
    let originalPath = params.originalPath ? resolve(params.originalPath) : '';
    if (!originalPath || !existsSync(originalPath)) {
      if (params.originalDataUrl) {
        const parsed = parseDataUrl(params.originalDataUrl);
        originalPath = join(exportDir, `original${parsed.ext}`);
        writeFileSync(originalPath, parsed.buffer);
      } else {
        originalPath = '';
      }
    }

    // 2. Save high-res composited annotated image
    const annotatedParsed = parseDataUrl(params.annotatedDataUrl);
    const annotatedPath = join(exportDir, `annotated${annotatedParsed.ext}`);
    writeFileSync(annotatedPath, annotatedParsed.buffer);

    // 3. Optional black-and-white mask image (if brush mask strokes exist)
    let maskPath: string | undefined;
    if (params.maskDataUrl) {
      const maskParsed = parseDataUrl(params.maskDataUrl);
      maskPath = join(exportDir, 'mask.png');
      writeFileSync(maskPath, maskParsed.buffer);
    }

    // 4. Build concise, structured Markdown summary for the AI model
    const markdownSummary = buildAnnotationMarkdown({
      imageName: params.imageName,
      width: params.width,
      height: params.height,
      originalPath,
      annotatedPath,
      maskPath,
      annotations: params.annotations,
      summaryNote: params.summaryNote?.trim() || '',
    });

    const jsonPath = join(exportDir, 'annotations.json');
    writeFileSync(
      jsonPath,
      JSON.stringify(
        {
          exportId,
          createdAt: now.toISOString(),
          imageName: params.imageName,
          width: params.width,
          height: params.height,
          originalPath,
          annotatedPath,
          maskPath: maskPath ?? null,
          summaryNote: params.summaryNote?.trim() || '',
          annotations: params.annotations,
        },
        null,
        2,
      ),
      'utf8',
    );

    const markdownPath = join(exportDir, 'annotations.md');
    writeFileSync(markdownPath, markdownSummary, 'utf8');

    const count = params.annotations.length;
    const label = `标注图: ${params.imageName}${count > 0 ? ` (${count}处批注)` : ''}`;

    return {
      exportId,
      exportDir,
      originalPath,
      annotatedPath,
      maskPath,
      jsonPath,
      markdownPath,
      markdownSummary,
      label,
      annotationCount: count,
    };
  }
}

export function buildAnnotationMarkdown(input: {
  imageName: string;
  width: number;
  height: number;
  originalPath: string;
  annotatedPath: string;
  maskPath?: string;
  annotations: ExportAnnotationSummary[];
  summaryNote: string;
}): string {
  const lines: string[] = [
    '[Image Annotation Package]',
    `- 图片名称: ${input.imageName} (${input.width}×${input.height})`,
    `- 标注合成图 (含圈选/箭头/编号，请先调用 read_file 高清查看): ${input.annotatedPath}`,
  ];
  if (input.originalPath) {
    lines.push(
      `- 干净原图 (无标记底图，如需重绘或局部修改请以此图为源图): ${input.originalPath}`,
    );
  }
  if (input.maskPath) {
    lines.push(`- 涂抹蒙版 Mask (白色区域为待修改范围): ${input.maskPath}`);
  }

  if (input.annotations.length > 0) {
    lines.push('', `### 标注明细 (共 ${input.annotations.length} 处)`);
    for (const ann of input.annotations) {
      const badge = ann.num > 0 ? formatCircledNumber(ann.num) : '•';
      const typeName = TYPE_LABEL_ZH[ann.type] || ann.type;
      let loc = '';
      if (ann.pointPct && (ann.type === 'pin' || ann.type === 'text' || ann.type === 'arrow')) {
        loc = `点位 x:${ann.pointPct.x}%, y:${ann.pointPct.y}%`;
      } else {
        const xEnd = Math.min(100, Math.round((ann.bboxPct.x + ann.bboxPct.w) * 10) / 10);
        const yEnd = Math.min(100, Math.round((ann.bboxPct.y + ann.bboxPct.h) * 10) / 10);
        loc = `区域 x:${ann.bboxPct.x}%-${xEnd}%, y:${ann.bboxPct.y}%-${yEnd}%`;
      }
      const note = ann.text ? ` — ${ann.text}` : '';
      lines.push(`- **${badge} [${typeName} · ${loc}]**${note}`);
    }
  }

  if (input.summaryNote) {
    lines.push('', '### 补充说明', input.summaryNote);
  }

  return lines.join('\n');
}
