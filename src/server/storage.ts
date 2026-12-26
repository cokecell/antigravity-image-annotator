import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import {
  normalizeDroppedPath,
  type DraftState,
  type ExportAnnotationSummary,
  type ExportResultPayload,
  type SupportedFileKind,
  type WorkspaceFileEntry,
} from '../shared/types.js';

export const IMAGE_MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
};

export const PDF_MIME = 'application/pdf';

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

const INLINE_MAX_BYTES = 5 * 1024 * 1024; // Files >5MB use chunked transfer
const CHUNK_SIZE = 2 * 1024 * 1024; // 2MB raw (~2.67MB base64) per chunk
const MAX_FILE_BYTES = 120 * 1024 * 1024; // 120MB ceiling for large multi-page PDFs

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
  return base || 'file';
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
    'application/pdf': '.pdf',
  };
  return {
    mime,
    ext: extMap[mime] ?? '.png',
    buffer: Buffer.from(match[2], 'base64'),
  };
}

export interface LoadedFilePayload {
  kind: SupportedFileKind;
  path: string;
  name: string;
  mime: string;
  size: number;
  imageKey: string;
  chunked: boolean;
  dataUrl?: string;
  base64?: string;
  chunkSize?: number;
  totalChunks?: number;
  draft: DraftState | null;
}

export class AnnotatorStorage {
  readonly dataDir: string;
  readonly draftsDir: string;
  readonly uploadsDir: string;
  readonly exportsDir: string;
  readonly settingsFile: string;
  readonly pdfAssetsDir: string;

  constructor(dataDir: string, pdfAssetsDir: string) {
    this.dataDir = resolve(dataDir);
    this.draftsDir = join(this.dataDir, 'drafts');
    this.uploadsDir = join(this.dataDir, 'uploads');
    this.exportsDir = join(this.dataDir, 'exports');
    this.settingsFile = join(this.dataDir, 'settings.json');
    this.pdfAssetsDir = resolve(pdfAssetsDir);
    this.ensureDirs();
  }

  private ensureDirs(): void {
    for (const dir of [this.dataDir, this.draftsDir, this.uploadsDir, this.exportsDir]) {
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
    }
  }

  saveRememberedWorkspaceDir(dir: string): void {
    const clean = dir.trim();
    if (!clean || !existsSync(clean)) return;
    try {
      this.ensureDirs();
      writeFileSync(
        this.settingsFile,
        JSON.stringify({ lastWorkspaceDir: resolve(clean), updatedAt: new Date().toISOString() }, null, 2),
        'utf8',
      );
    } catch {
      // ignore
    }
  }

  loadRememberedWorkspaceDir(): string {
    if (!existsSync(this.settingsFile)) return '';
    try {
      const data = JSON.parse(readFileSync(this.settingsFile, 'utf8')) as {
        lastWorkspaceDir?: string;
      };
      if (data.lastWorkspaceDir && existsSync(data.lastWorkspaceDir)) {
        return data.lastWorkspaceDir;
      }
    } catch {
      // ignore
    }
    return '';
  }

  /**
   * Resolve a path or file:// URI dropped from Antigravity workspace, Explorer, or clipboard.
   */
  resolveInputFilePath(rawPath: string, workspaceDir?: string): string {
    const norm = normalizeDroppedPath(rawPath);
    if (!norm) {
      throw new Error('文件路径为空');
    }

    const candidates: string[] = [];
    if (isAbsolute(norm)) {
      candidates.push(resolve(norm));
    } else {
      if (workspaceDir && existsSync(workspaceDir)) {
        candidates.push(resolve(workspaceDir, norm));
      }
      const remembered = this.loadRememberedWorkspaceDir();
      if (remembered && remembered !== workspaceDir) {
        candidates.push(resolve(remembered, norm));
      }
      candidates.push(resolve(norm));
    }

    for (const cand of candidates) {
      if (existsSync(cand)) return cand;
    }

    // Fallback: recursive filename / suffix search inside workspace roots
    // (handles bare filenames like "方案B样板.png" dropped from chat links when Chromium strips file:// URIs)
    const searchRoots = [
      workspaceDir && existsSync(workspaceDir) ? resolve(workspaceDir) : '',
      this.loadRememberedWorkspaceDir(),
    ].filter((d, i, arr) => Boolean(d) && arr.indexOf(d) === i);

    const targetNorm = norm.replace(/\\/g, '/').toLowerCase();
    const targetBase = basename(norm).toLowerCase();

    for (const rootDir of searchRoots) {
      const found = this.findFileByNameOrSuffix(rootDir, targetNorm, targetBase, 5);
      if (found) return found;
    }

    throw new Error(`找不到文件: ${norm}`);
  }

  private findFileByNameOrSuffix(
    rootDir: string,
    targetRelLower: string,
    targetBaseLower: string,
    maxDepth: number,
  ): string | null {
    let bestPath: string | null = null;
    let bestMtime = -1;
    let visited = 0;

    const walk = (dir: string, depth: number) => {
      if (depth > maxDepth || visited > 4000) return;
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (visited > 4000) break;
        visited++;
        const name = entry.name;
        if (name.startsWith('.') || IGNORED_DIRS.has(name)) continue;
        const fullPath = join(dir, name);
        if (entry.isDirectory()) {
          walk(fullPath, depth + 1);
          continue;
        }
        const relLower = relative(rootDir, fullPath).replace(/\\/g, '/').toLowerCase();
        if (
          name.toLowerCase() === targetBaseLower ||
          relLower === targetRelLower ||
          relLower.endsWith('/' + targetRelLower)
        ) {
          try {
            const mt = statSync(fullPath).mtimeMs;
            if (mt > bestMtime) {
              bestMtime = mt;
              bestPath = fullPath;
            }
          } catch {
            if (!bestPath) bestPath = fullPath;
          }
        }
      }
    };

    walk(rootDir, 0);
    return bestPath;
  }

  listWorkspaceFiles(
    rootDir: string,
    maxDepth = 4,
    maxFiles = 300,
  ): { rootDir: string; files: WorkspaceFileEntry[] } {
    const resolvedRoot = resolve(rootDir);
    if (!existsSync(resolvedRoot)) {
      return { rootDir: resolvedRoot, files: [] };
    }
    this.saveRememberedWorkspaceDir(resolvedRoot);

    const files: WorkspaceFileEntry[] = [];
    const walk = (dir: string, depth: number) => {
      if (depth > maxDepth || files.length >= maxFiles) return;
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        if (files.length >= maxFiles) break;
        const name = entry.name;
        if (name.startsWith('.') || IGNORED_DIRS.has(name)) continue;

        const fullPath = join(dir, name);
        if (entry.isDirectory()) {
          walk(fullPath, depth + 1);
          continue;
        }
        const ext = extname(name).toLowerCase();
        let kind: SupportedFileKind | null = null;
        if (ext === '.pdf') kind = 'pdf';
        else if (IMAGE_MIME_MAP[ext]) kind = 'image';
        if (!kind) continue;

        try {
          const st = statSync(fullPath);
          const relPath = relative(resolvedRoot, fullPath);
          const parentFolder = dirname(relPath);
          files.push({
            path: fullPath,
            relPath,
            name,
            folder: parentFolder === '.' ? '' : parentFolder,
            kind,
            size: st.size,
            mtimeMs: st.mtimeMs,
          });
        } catch {
          // ignore unreadable entry
        }
      }
    };

    walk(resolvedRoot, 0);
    files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return { rootDir: resolvedRoot, files };
  }

  loadFile(rawPath: string, workspaceDir?: string): LoadedFilePayload {
    const fullPath = this.resolveInputFilePath(rawPath, workspaceDir);
    const st = statSync(fullPath);
    if (!st.isFile()) {
      throw new Error(`目标不是文件: ${fullPath}`);
    }
    if (st.size > MAX_FILE_BYTES) {
      throw new Error(`文件超过 120MB 限制 (${(st.size / (1024 * 1024)).toFixed(1)} MB)`);
    }

    const ext = extname(fullPath).toLowerCase();
    const isPdf = ext === '.pdf';
    const mime = isPdf ? PDF_MIME : IMAGE_MIME_MAP[ext];
    if (!mime) {
      throw new Error(`不支持的文件格式: ${ext || '(无扩展名)'}（支持 PNG/JPG/WebP/GIF/BMP/PDF）`);
    }

    const kind: SupportedFileKind = isPdf ? 'pdf' : 'image';
    const imageKey = hashKey(fullPath.toLowerCase());
    const draft = isPdf ? this.loadDraft(hashKey(`${fullPath.toLowerCase()}#page=1`)) : this.loadDraft(imageKey);

    if (st.size > INLINE_MAX_BYTES) {
      const totalChunks = Math.ceil(st.size / CHUNK_SIZE);
      return {
        kind,
        path: fullPath,
        name: basename(fullPath),
        mime,
        size: st.size,
        imageKey,
        chunked: true,
        chunkSize: CHUNK_SIZE,
        totalChunks,
        draft,
      };
    }

    const buf = readFileSync(fullPath);
    const base64 = buf.toString('base64');
    return {
      kind,
      path: fullPath,
      name: basename(fullPath),
      mime,
      size: st.size,
      imageKey,
      chunked: false,
      base64: isPdf ? base64 : undefined,
      dataUrl: isPdf ? undefined : `data:${mime};base64,${base64}`,
      draft,
    };
  }

  readFileChunk(
    rawPath: string,
    chunkIndex: number,
    chunkSize = CHUNK_SIZE,
  ): { chunkIndex: number; base64: string; byteLength: number } {
    const fullPath = resolve(rawPath);
    if (!existsSync(fullPath)) {
      throw new Error(`文件不存在: ${fullPath}`);
    }
    const st = statSync(fullPath);
    const offset = chunkIndex * chunkSize;
    if (offset < 0 || offset >= st.size) {
      throw new Error(`分片索引越界: ${chunkIndex}`);
    }
    const len = Math.min(chunkSize, st.size - offset);
    const buf = Buffer.allocUnsafe(len);
    const fd = openSync(fullPath, 'r');
    try {
      readSync(fd, buf, 0, len, offset);
    } finally {
      closeSync(fd);
    }
    return {
      chunkIndex,
      base64: buf.toString('base64'),
      byteLength: len,
    };
  }

  readPdfAsset(kind: 'cMapUrl' | 'standardFontDataUrl', filename: string): string {
    const subDir = kind === 'cMapUrl' ? 'cmaps' : 'standard_fonts';
    const baseDir = resolve(this.pdfAssetsDir, subDir);
    const safeName = basename(filename);
    const target = resolve(baseDir, safeName);
    if (!target.startsWith(baseDir) || !existsSync(target)) {
      throw new Error(`PDF asset not found: ${subDir}/${safeName}`);
    }
    return readFileSync(target).toString('base64');
  }

  saveUploadedSource(
    fileName: string,
    dataUrlOrBase64: string,
    mimeHint?: string,
  ): {
    originalPath: string;
    imageKey: string;
    name: string;
    size: number;
    kind: SupportedFileKind;
  } {
    this.ensureDirs();
    let buffer: Buffer;
    let ext: string;
    let kind: SupportedFileKind;

    if (dataUrlOrBase64.startsWith('data:')) {
      const parsed = parseDataUrl(dataUrlOrBase64);
      buffer = parsed.buffer;
      ext = parsed.ext;
      kind = parsed.mime === PDF_MIME ? 'pdf' : 'image';
    } else {
      buffer = Buffer.from(dataUrlOrBase64, 'base64');
      const lowerExt = extname(fileName).toLowerCase();
      if (mimeHint === PDF_MIME || lowerExt === '.pdf') {
        ext = '.pdf';
        kind = 'pdf';
      } else {
        ext = IMAGE_MIME_MAP[lowerExt] ? lowerExt : '.png';
        kind = 'image';
      }
    }

    const contentHash = createHash('sha1').update(buffer).digest('hex').slice(0, 12);
    const slug = sanitizeSlug(fileName);
    const outName = `${slug}_${contentHash}${ext}`;
    const originalPath = join(this.uploadsDir, outName);
    if (!existsSync(originalPath)) {
      writeFileSync(originalPath, buffer);
    }
    return {
      originalPath,
      imageKey: hashKey(originalPath.toLowerCase()),
      name: fileName || outName,
      size: buffer.length,
      kind,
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
          pdfPage: payload.pdfPage,
          pdfTotalPages: payload.pdfTotalPages,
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
    pdfPage?: number;
    pdfTotalPages?: number;
    updatedAt?: string;
  } | null {
    const p = join(this.draftsDir, 'last-session.json');
    if (!existsSync(p)) return null;
    try {
      const data = JSON.parse(readFileSync(p, 'utf8')) as {
        imageKey?: string;
        originalPath?: string;
        imageName?: string;
        pdfPage?: number;
        pdfTotalPages?: number;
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
    sourcePdfPath?: string;
    pdfPage?: number;
    pdfTotalPages?: number;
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
    const pageSuffix = params.pdfPage ? `_p${params.pdfPage}` : '';
    const slug = sanitizeSlug(params.imageName);
    const exportId = `${stamp}_${slug}${pageSuffix}`;
    const exportDir = join(this.exportsDir, exportId);
    mkdirSync(exportDir, { recursive: true });

    // 1. Resolve or save clean original image (for PDFs, always save the clean rendered page PNG!)
    let originalPath = '';
    const isPdfSource = Boolean(params.sourcePdfPath || params.pdfPage);
    if (!isPdfSource && params.originalPath && existsSync(params.originalPath)) {
      originalPath = resolve(params.originalPath);
    } else if (params.originalDataUrl) {
      const parsed = parseDataUrl(params.originalDataUrl);
      const origName = params.pdfPage ? `page_${params.pdfPage}_original${parsed.ext}` : `original${parsed.ext}`;
      originalPath = join(exportDir, origName);
      writeFileSync(originalPath, parsed.buffer);
    } else if (params.originalPath && existsSync(params.originalPath)) {
      originalPath = resolve(params.originalPath);
    }

    // 2. Save high-res composited annotated image
    const annotatedParsed = parseDataUrl(params.annotatedDataUrl);
    const annotatedPath = join(exportDir, `annotated${annotatedParsed.ext}`);
    writeFileSync(annotatedPath, annotatedParsed.buffer);

    // 3. Optional black-and-white mask image
    let maskPath: string | undefined;
    if (params.maskDataUrl) {
      const maskParsed = parseDataUrl(params.maskDataUrl);
      maskPath = join(exportDir, 'mask.png');
      writeFileSync(maskPath, maskParsed.buffer);
    }

    const sourcePdfPath =
      params.sourcePdfPath && existsSync(params.sourcePdfPath)
        ? resolve(params.sourcePdfPath)
        : undefined;

    // 4. Build concise, structured Markdown summary
    const markdownSummary = buildAnnotationMarkdown({
      imageName: params.imageName,
      width: params.width,
      height: params.height,
      originalPath,
      sourcePdfPath,
      pdfPage: params.pdfPage,
      pdfTotalPages: params.pdfTotalPages,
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
          sourcePdfPath: sourcePdfPath ?? null,
          pdfPage: params.pdfPage ?? null,
          pdfTotalPages: params.pdfTotalPages ?? null,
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
    const pageTag = params.pdfPage ? `P${params.pdfPage}` : '';
    const metaParts = [pageTag, count > 0 ? `${count}处批注` : ''].filter(Boolean).join(' · ');
    const label = `标注: ${params.imageName}${metaParts ? ` (${metaParts})` : ''}`;

    return {
      exportId,
      exportDir,
      originalPath,
      sourcePdfPath,
      pdfPage: params.pdfPage,
      pdfTotalPages: params.pdfTotalPages,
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
  sourcePdfPath?: string;
  pdfPage?: number;
  pdfTotalPages?: number;
  annotatedPath: string;
  maskPath?: string;
  annotations: ExportAnnotationSummary[];
  summaryNote: string;
}): string {
  const pageInfo = input.pdfPage
    ? ` · 第 ${input.pdfPage}${input.pdfTotalPages ? ` / ${input.pdfTotalPages}` : ''} 页`
    : '';
  const lines: string[] = [
    '[Image Annotation Package]',
    `- 文件名称: ${input.imageName}${pageInfo} (${input.width}×${input.height})`,
  ];
  if (input.sourcePdfPath) {
    lines.push(`- 源 PDF 文件: ${input.sourcePdfPath}${pageInfo}`);
  }
  lines.push(
    `- 标注合成图 (含圈选/箭头/编号，请先调用 read_file 高清查看): ${input.annotatedPath}`,
  );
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
