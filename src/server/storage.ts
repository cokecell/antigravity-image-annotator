import { createHash } from 'node:crypto';
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import {
  normalizeDroppedPath,
  type BatchExportResultPayload,
  type BatchItemExportSummary,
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
const MAX_STAGING_BLOB_BYTES = 200 * 1024 * 1024; // 200MB text/base64 ceiling for staged uploads/exports
const STAGING_TTL_MS = 6 * 60 * 60 * 1000; // Auto-prune orphaned staging blobs after 6h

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
  const sep = dataUrl.indexOf(';base64,');
  if (!dataUrl.startsWith('data:') || sep < 5) {
    throw new Error('Invalid base64 data URL');
  }
  const mime = dataUrl.slice(5, sep).split(';')[0].trim().toLowerCase();
  const base64Body = dataUrl.slice(sep + 8);
  if (!mime || !base64Body) {
    throw new Error('Invalid base64 data URL');
  }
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
    buffer: Buffer.from(base64Body, 'base64'),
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
  readonly stagingDir: string;
  readonly settingsFile: string;
  readonly pdfAssetsDir: string;

  constructor(dataDir: string, pdfAssetsDir: string) {
    this.dataDir = resolve(dataDir);
    this.draftsDir = join(this.dataDir, 'drafts');
    this.uploadsDir = join(this.dataDir, 'uploads');
    this.exportsDir = join(this.dataDir, 'exports');
    this.stagingDir = join(this.dataDir, '.staging');
    this.settingsFile = join(this.dataDir, 'settings.json');
    this.pdfAssetsDir = resolve(pdfAssetsDir);
    this.ensureDirs();
    this.cleanupStaleStaging();
  }

  private ensureDirs(): void {
    for (const dir of [
      this.dataDir,
      this.draftsDir,
      this.uploadsDir,
      this.exportsDir,
      this.stagingDir,
    ]) {
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
    }
  }

  private cleanupStaleStaging(): void {
    try {
      const now = Date.now();
      for (const name of readdirSync(this.stagingDir)) {
        if (!name.endsWith('.blob')) continue;
        const p = join(this.stagingDir, name);
        try {
          if (now - statSync(p).mtimeMs > STAGING_TTL_MS) {
            unlinkSync(p);
          }
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
  }

  private resolveStagingPath(blobId: string): string {
    if (!/^[a-zA-Z0-9_-]{6,64}$/.test(blobId)) {
      throw new Error(`Invalid staging blobId: ${blobId}`);
    }
    return join(this.stagingDir, `${blobId}.blob`);
  }

  writeBlobChunk(
    blobId: string,
    chunkIndex: number,
    data: string,
  ): { blobId: string; chunkIndex: number; bytesWritten: number } {
    this.ensureDirs();
    const target = this.resolveStagingPath(blobId);
    const bytesWritten = Buffer.byteLength(data, 'utf8');
    if (chunkIndex === 0) {
      if (bytesWritten > MAX_STAGING_BLOB_BYTES) {
        throw new Error('Staged payload exceeds maximum allowed size');
      }
      writeFileSync(target, data, 'utf8');
    } else {
      if (!existsSync(target)) {
        throw new Error(`Staging blob not initialized: ${blobId}`);
      }
      const existingSize = statSync(target).size;
      if (existingSize + bytesWritten > MAX_STAGING_BLOB_BYTES) {
        this.deleteBlob(blobId);
        throw new Error('Staged payload exceeds maximum allowed size');
      }
      appendFileSync(target, data, 'utf8');
    }
    return { blobId, chunkIndex, bytesWritten };
  }

  readBlob(blobId: string): string {
    const target = this.resolveStagingPath(blobId);
    if (!existsSync(target)) {
      throw new Error(`Staging blob not found: ${blobId}`);
    }
    return readFileSync(target, 'utf8');
  }

  deleteBlob(blobId?: string): void {
    if (!blobId) return;
    try {
      const target = this.resolveStagingPath(blobId);
      if (existsSync(target)) {
        unlinkSync(target);
      }
    } catch {
      // ignore
    }
  }

  consumeBlob(blobId: string): string {
    try {
      return this.readBlob(blobId);
    } finally {
      this.deleteBlob(blobId);
    }
  }

  private loadSettingsObject(): {
    lastWorkspaceDir?: string;
    lang?: 'zh' | 'en';
    updatedAt?: string;
  } {
    if (!existsSync(this.settingsFile)) return {};
    try {
      return JSON.parse(readFileSync(this.settingsFile, 'utf8')) as {
        lastWorkspaceDir?: string;
        lang?: 'zh' | 'en';
        updatedAt?: string;
      };
    } catch {
      return {};
    }
  }

  saveSettings(patch: { lastWorkspaceDir?: string; lang?: 'zh' | 'en' }): void {
    try {
      this.ensureDirs();
      const prev = this.loadSettingsObject();
      const next = {
        ...prev,
        ...(patch.lastWorkspaceDir && existsSync(patch.lastWorkspaceDir)
          ? { lastWorkspaceDir: resolve(patch.lastWorkspaceDir) }
          : {}),
        ...(patch.lang === 'zh' || patch.lang === 'en' ? { lang: patch.lang } : {}),
        updatedAt: new Date().toISOString(),
      };
      writeFileSync(this.settingsFile, JSON.stringify(next, null, 2), 'utf8');
    } catch {
      // ignore
    }
  }

  loadSavedLang(): 'zh' | 'en' | undefined {
    const s = this.loadSettingsObject();
    return s.lang === 'zh' || s.lang === 'en' ? s.lang : undefined;
  }

  saveRememberedWorkspaceDir(dir: string): void {
    const clean = dir.trim();
    if (!clean || !existsSync(clean)) return;
    this.saveSettings({ lastWorkspaceDir: clean });
  }

  loadRememberedWorkspaceDir(): string {
    const data = this.loadSettingsObject();
    if (data.lastWorkspaceDir && existsSync(data.lastWorkspaceDir)) {
      return data.lastWorkspaceDir;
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
    originalBlobId?: string;
    sourcePdfPath?: string;
    pdfPage?: number;
    pdfTotalPages?: number;
    annotatedDataUrl?: string;
    annotatedBlobId?: string;
    maskDataUrl?: string;
    maskBlobId?: string;
    width: number;
    height: number;
    annotations: ExportAnnotationSummary[];
    summaryNote?: string;
    batchId?: string;
    batchIndex?: number;
  }): ExportResultPayload {
    this.ensureDirs();

    const blobIds = [params.originalBlobId, params.annotatedBlobId, params.maskBlobId].filter(
      (id): id is string => Boolean(id),
    );
    let resolvedOriginalDataUrl = params.originalDataUrl;
    let resolvedAnnotatedDataUrl = params.annotatedDataUrl;
    let resolvedMaskDataUrl = params.maskDataUrl;
    try {
      if (params.originalBlobId) resolvedOriginalDataUrl = this.readBlob(params.originalBlobId);
      if (params.annotatedBlobId) resolvedAnnotatedDataUrl = this.readBlob(params.annotatedBlobId);
      if (params.maskBlobId) resolvedMaskDataUrl = this.readBlob(params.maskBlobId);
    } finally {
      for (const id of blobIds) {
        this.deleteBlob(id);
      }
    }

    if (!resolvedAnnotatedDataUrl) {
      throw new Error('缺少标注图数据 (annotatedDataUrl / annotatedBlobId)');
    }

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp =
      `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_` +
      `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const pageSuffix = params.pdfPage ? `_p${params.pdfPage}` : '';
    const slug = sanitizeSlug(params.imageName);
    let exportId: string;
    let exportDir: string;
    if (params.batchId) {
      if (!/^[a-zA-Z0-9_-]{4,64}$/.test(params.batchId)) {
        throw new Error(`Invalid batchId: ${params.batchId}`);
      }
      const idxTag = pad(Math.max(1, params.batchIndex ?? 1));
      exportId = `${params.batchId}/${idxTag}_${slug}${pageSuffix}`;
      exportDir = join(this.exportsDir, params.batchId, `${idxTag}_${slug}${pageSuffix}`);
    } else {
      exportId = `${stamp}_${slug}${pageSuffix}`;
      exportDir = join(this.exportsDir, exportId);
    }
    mkdirSync(exportDir, { recursive: true });

    // 1. Resolve or save clean original image (for PDFs, always save the clean rendered page PNG!)
    let originalPath = '';
    const isPdfSource = Boolean(params.sourcePdfPath || params.pdfPage);
    if (!isPdfSource && params.originalPath && existsSync(params.originalPath)) {
      originalPath = resolve(params.originalPath);
    } else if (resolvedOriginalDataUrl) {
      const parsed = parseDataUrl(resolvedOriginalDataUrl);
      const origName = params.pdfPage ? `page_${params.pdfPage}_original${parsed.ext}` : `original${parsed.ext}`;
      originalPath = join(exportDir, origName);
      writeFileSync(originalPath, parsed.buffer);
    } else if (params.originalPath && existsSync(params.originalPath)) {
      originalPath = resolve(params.originalPath);
    }

    // 2. Save high-res composited annotated image
    const annotatedParsed = parseDataUrl(resolvedAnnotatedDataUrl);
    const annotatedPath = join(exportDir, `annotated${annotatedParsed.ext}`);
    writeFileSync(annotatedPath, annotatedParsed.buffer);

    // 3. Optional black-and-white mask image
    let maskPath: string | undefined;
    if (resolvedMaskDataUrl) {
      const maskParsed = parseDataUrl(resolvedMaskDataUrl);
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

  finalizeBatchExport(params: {
    batchId: string;
    globalSummaryNote?: string;
    items: BatchItemExportSummary[];
  }): BatchExportResultPayload {
    this.ensureDirs();
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(params.batchId)) {
      throw new Error(`Invalid batchId: ${params.batchId}`);
    }
    if (!params.items || params.items.length === 0) {
      throw new Error('批量打包清单为空');
    }

    const batchDir = join(this.exportsDir, params.batchId);
    mkdirSync(batchDir, { recursive: true });

    const normalizedItems: BatchItemExportSummary[] = params.items.map((item, idx) => ({
      ...item,
      index: idx + 1,
      itemNote: item.itemNote?.trim() || undefined,
    }));

    const totalAnnotations = normalizedItems.reduce(
      (sum, item) => sum + item.annotations.length,
      0,
    );

    const jsonPath = join(batchDir, 'batch.json');
    const markdownPath = join(batchDir, 'batch.md');

    const markdownSummary = buildBatchAnnotationMarkdown({
      batchJsonPath: jsonPath,
      globalSummaryNote: params.globalSummaryNote?.trim() || '',
      items: normalizedItems,
    });

    writeFileSync(
      jsonPath,
      JSON.stringify(
        {
          batchId: params.batchId,
          createdAt: new Date().toISOString(),
          itemCount: normalizedItems.length,
          totalAnnotations,
          globalSummaryNote: params.globalSummaryNote?.trim() || '',
          items: normalizedItems,
        },
        null,
        2,
      ),
      'utf8',
    );

    writeFileSync(markdownPath, markdownSummary, 'utf8');

    const countNote = totalAnnotations > 0 ? ` · 共${totalAnnotations}处批注` : '';
    const label = `批量标注: ${normalizedItems.length}项${countNote}`;

    return {
      batchId: params.batchId,
      batchDir,
      jsonPath,
      markdownPath,
      markdownSummary,
      label,
      itemCount: normalizedItems.length,
      totalAnnotations,
      items: normalizedItems,
    };
  }
}

export function buildBatchAnnotationMarkdown(input: {
  batchJsonPath: string;
  globalSummaryNote: string;
  items: BatchItemExportSummary[];
}): string {
  const totalAnnotations = input.items.reduce((sum, it) => sum + it.annotations.length, 0);
  const lines: string[] = [
    `[Image Annotation Package] (Batch / 多图批量打包 · 共 ${input.items.length} 项 · 合计 ${totalAnnotations} 处标注)`,
    `- 批量清单 JSON: ${input.batchJsonPath}`,
  ];

  if (input.globalSummaryNote) {
    lines.push('', '### 整体修改要求', input.globalSummaryNote);
  }

  const total = input.items.length;
  for (let i = 0; i < total; i++) {
    const item = input.items[i];
    const pageInfo = item.pdfPage
      ? ` · 第 ${item.pdfPage}${item.pdfTotalPages ? ` / ${item.pdfTotalPages}` : ''} 页`
      : '';
    lines.push(
      '',
      '---',
      '',
      `## 图 ${i + 1} / ${total}：${item.imageName}${pageInfo} (${item.width}×${item.height})`,
    );
    if (item.sourcePdfPath) {
      lines.push(`- 源 PDF 文件: ${item.sourcePdfPath}${pageInfo}`);
    }
    lines.push(
      `- 标注合成图 (含圈选/箭头/编号，请先调用 read_file 高清查看): ${item.annotatedPath}`,
    );
    if (item.originalPath) {
      lines.push(
        `- 干净原图 (无标记底图，如需重绘或局部修改请以此图为源图): ${item.originalPath}`,
      );
    }
    if (item.maskPath) {
      lines.push(`- 涂抹蒙版 Mask (白色区域为待修改范围): ${item.maskPath}`);
    }

    if (item.annotations.length > 0) {
      lines.push(`- 标注明细 (${item.annotations.length} 处):`);
      for (const ann of item.annotations) {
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
        lines.push(`  - **${badge} [${typeName} · ${loc}]**${note}`);
      }
    }

    if (item.itemNote && item.itemNote !== input.globalSummaryNote) {
      lines.push(`- 单图补充说明: ${item.itemNote}`);
    }
  }

  return lines.join('\n');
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
