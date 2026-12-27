export type ToolType =
  | 'select'
  | 'pen'
  | 'rect'
  | 'ellipse'
  | 'arrow'
  | 'pin'
  | 'text'
  | 'mask';

export type DrawableType = Exclude<ToolType, 'select'>;
export type SupportedFileKind = 'image' | 'pdf';

export interface Point {
  x: number;
  y: number;
}

export interface AnnotationItem {
  id: string;
  num: number;
  type: DrawableType;
  color: string;
  strokeWidth: number;
  x?: number;
  y?: number;
  x2?: number;
  y2?: number;
  points?: Point[];
  px?: number;
  py?: number;
  text: string;
  showBadge?: boolean;
}

export interface AnnotationBboxPct {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ExportAnnotationSummary {
  num: number;
  type: DrawableType;
  color: string;
  text: string;
  bboxPct: AnnotationBboxPct;
  pointPct?: { x: number; y: number };
}

export interface DraftState {
  version: 1;
  imageKey: string;
  imageName: string;
  originalPath?: string;
  pdfPage?: number;
  pdfTotalPages?: number;
  width: number;
  height: number;
  annotations: AnnotationItem[];
  summaryNote: string;
  updatedAt: string;
}

export interface WorkspaceFileEntry {
  path: string;
  relPath: string;
  name: string;
  folder: string;
  kind: SupportedFileKind;
  size: number;
  mtimeMs: number;
}

export interface ExportResultPayload {
  exportId: string;
  exportDir: string;
  originalPath: string;
  sourcePdfPath?: string;
  pdfPage?: number;
  pdfTotalPages?: number;
  annotatedPath: string;
  maskPath?: string;
  jsonPath: string;
  markdownPath: string;
  markdownSummary: string;
  label: string;
  annotationCount: number;
}

export interface BatchItemExportSummary {
  index: number;
  imageName: string;
  width: number;
  height: number;
  originalPath: string;
  sourcePdfPath?: string;
  pdfPage?: number;
  pdfTotalPages?: number;
  annotatedPath: string;
  maskPath?: string;
  itemNote?: string;
  annotations: ExportAnnotationSummary[];
}

export interface BatchExportResultPayload {
  batchId: string;
  batchDir: string;
  jsonPath: string;
  markdownPath: string;
  markdownSummary: string;
  label: string;
  itemCount: number;
  totalAnnotations: number;
  items: BatchItemExportSummary[];
}

export const SUPPORTED_IMAGE_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.bmp',
]);

export function detectKindFromName(nameOrPath: string): SupportedFileKind | null {
  const clean = nameOrPath.split(/[?#]/)[0].trim().toLowerCase();
  const dot = clean.lastIndexOf('.');
  if (dot < 0) return null;
  const ext = clean.slice(dot);
  if (ext === '.pdf') return 'pdf';
  if (SUPPORTED_IMAGE_EXTS.has(ext)) return 'image';
  return null;
}

/**
 * Normalize a file URI or OS path extracted from drag-and-drop / clipboard payloads.
 * Handles file:///E:/%E5%9B%BE%E7%89%87/..., quoted paths, @relative/path, etc.
 */
export function normalizeDroppedPath(raw: string): string {
  let s = raw.trim();
  if (!s) return '';

  // Strip surrounding single/double quotes or angle brackets
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'")) ||
    (s.startsWith('<') && s.endsWith('>'))
  ) {
    s = s.slice(1, -1).trim();
  }

  // Strip leading @ from Antigravity / IDE mention chips (e.g. @02大厅/01.png)
  if (s.startsWith('@') && !s.startsWith('@@')) {
    s = s.slice(1).trim();
  }

  // Unescape backslash-escaped spaces from IDE mentions
  if (!s.includes(':\\') && s.includes('\\ ')) {
    s = s.replace(/\\ /g, ' ');
  }

  // Handle file:// URIs (Windows & POSIX)
  if (/^file:\/\//i.test(s)) {
    // Drop fragment/query if any
    s = s.split(/[?#]/)[0];
    // Remove scheme: file:///C:/... or file://localhost/C:/... or file://server/share
    let rest = s.replace(/^file:\/\//i, '');
    if (/^localhost\//i.test(rest)) {
      rest = rest.slice('localhost'.length);
    }
    try {
      rest = decodeURIComponent(rest);
    } catch {
      // keep partially decoded string if malformed percent-encoding
    }
    // Windows drive path: /E:/foo or /e:/foo -> E:/foo
    if (/^\/[a-zA-Z]:[\\/]/.test(rest)) {
      rest = rest.slice(1);
    }
    return rest;
  }

  return s;
}

/**
 * Extract all local paths or data URLs from string drag-and-drop payloads (supports multi-file drops).
 */
export function extractPathsFromDropPayloads(payloads: {
  customPath?: string;
  uriList?: string;
  vscodeUriList?: string;
  resourceUrls?: string;
  codeEditors?: string;
  plainText?: string;
  html?: string;
  extraEntries?: Record<string, string>;
}): Array<{ kind: 'path' | 'dataUrl'; value: string }> {
  const results: Array<{ kind: 'path' | 'dataUrl'; value: string }> = [];
  const seen = new Set<string>();
  const add = (kind: 'path' | 'dataUrl', value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    const dedupeKey = `${kind}:${trimmed.toLowerCase()}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    results.push({ kind, value: trimmed });
  };

  if (payloads.customPath?.trim()) {
    add('path', payloads.customPath);
    return results;
  }

  for (const jsonRaw of [payloads.resourceUrls, payloads.codeEditors]) {
    if (!jsonRaw?.trim()) continue;
    try {
      const parsed = JSON.parse(jsonRaw) as unknown;
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const entry of list) {
        const candidate =
          typeof entry === 'string'
            ? entry
            : entry && typeof entry === 'object'
              ? String(
                  (entry as Record<string, unknown>).uri ??
                    (entry as Record<string, unknown>).resource ??
                    (entry as Record<string, unknown>).path ??
                    '',
                )
              : '';
        const norm = normalizeDroppedPath(candidate);
        if (norm) add('path', norm);
      }
    } catch {
      // ignore invalid JSON
    }
  }
  if (results.length > 0) return results;

  for (const listRaw of [payloads.uriList, payloads.vscodeUriList]) {
    if (!listRaw?.trim()) continue;
    const lines = listRaw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    for (const line of lines) {
      if (line.startsWith('data:image/') || line.startsWith('data:application/pdf')) {
        add('dataUrl', line);
      } else {
        const norm = normalizeDroppedPath(line);
        if (norm) add('path', norm);
      }
    }
  }
  if (results.length > 0) return results;

  const single = extractPathFromDropPayloads(payloads);
  if (single) add(single.kind, single.value);
  return results;
}

/**
 * Extract the best local path or data URL from string drag-and-drop payloads.
 */
export function extractPathFromDropPayloads(payloads: {
  customPath?: string;
  uriList?: string;
  vscodeUriList?: string;
  resourceUrls?: string;
  codeEditors?: string;
  plainText?: string;
  html?: string;
  extraEntries?: Record<string, string>;
}): { kind: 'path' | 'dataUrl'; value: string } | null {
  // 1. Direct internal workspace drawer drag
  if (payloads.customPath?.trim()) {
    return { kind: 'path', value: payloads.customPath.trim() };
  }

  // 2. JSON array payloads (ResourceURLs / CodeEditors)
  for (const jsonRaw of [payloads.resourceUrls, payloads.codeEditors]) {
    if (!jsonRaw?.trim()) continue;
    try {
      const parsed = JSON.parse(jsonRaw) as unknown;
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const entry of list) {
        const candidate =
          typeof entry === 'string'
            ? entry
            : entry && typeof entry === 'object'
              ? String(
                  (entry as Record<string, unknown>).uri ??
                    (entry as Record<string, unknown>).resource ??
                    (entry as Record<string, unknown>).path ??
                    '',
                )
              : '';
        const norm = normalizeDroppedPath(candidate);
        if (norm) return { kind: 'path', value: norm };
      }
    } catch {
      // ignore invalid JSON
    }
  }

  // 3. URI lists (text/uri-list, application/vnd.code.uri-list)
  for (const listRaw of [payloads.uriList, payloads.vscodeUriList]) {
    if (!listRaw?.trim()) continue;
    const lines = listRaw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    for (const line of lines) {
      if (line.startsWith('data:image/') || line.startsWith('data:application/pdf')) {
        return { kind: 'dataUrl', value: line };
      }
      const norm = normalizeDroppedPath(line);
      if (norm) return { kind: 'path', value: norm };
    }
  }

  // 4. Plain text (file URI, Windows/POSIX path, or @relative/path)
  if (payloads.plainText?.trim()) {
    const firstLine = payloads.plainText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean);
    if (firstLine) {
      if (firstLine.startsWith('data:image/') || firstLine.startsWith('data:application/pdf')) {
        return { kind: 'dataUrl', value: firstLine };
      }
      const norm = normalizeDroppedPath(firstLine);
      if (norm && detectKindFromName(norm)) {
        return { kind: 'path', value: norm };
      }
      // Also allow absolute path or file URI even if extension check happens server-side
      if (/^([a-zA-Z]:[\\/]|\\\\|\/)/.test(norm)) {
        return { kind: 'path', value: norm };
      }
    }
  }

  // 5. HTML snippet (<img src="..."> or <a href="file:///...">)
  if (payloads.html?.trim()) {
    const imgMatch = /<img[^>]+src=["']([^"']+)["']/i.exec(payloads.html);
    if (imgMatch?.[1]) {
      const src = imgMatch[1].replace(/&amp;/g, '&');
      if (src.startsWith('data:image/')) {
        return { kind: 'dataUrl', value: src };
      }
      if (/^file:\/\//i.test(src)) {
        const norm = normalizeDroppedPath(src);
        if (norm) return { kind: 'path', value: norm };
      }
    }
    const hrefMatch = /href=["'](file:\/\/[^"']+)["']/i.exec(payloads.html);
    if (hrefMatch?.[1]) {
      const norm = normalizeDroppedPath(hrefMatch[1].replace(/&amp;/g, '&'));
      if (norm) return { kind: 'path', value: norm };
    }
    // Extract bare filename from rendered link text (e.g., <a>foo.png</a>)
    const stripped = payloads.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const fileInHtml = /[^\s"'<>\\/:*?]+\.(?:png|jpe?g|webp|gif|bmp|pdf)/i.exec(stripped);
    if (fileInHtml?.[0]) {
      return { kind: 'path', value: fileInHtml[0] };
    }
  }

  // 6. Catch-all scan across any proprietary host MIME types
  if (payloads.extraEntries) {
    for (const raw of Object.values(payloads.extraEntries)) {
      if (!raw?.trim()) continue;
      if (raw.trim().startsWith('{') || raw.trim().startsWith('[')) {
        try {
          const parsed = JSON.parse(raw) as unknown;
          const found = findPathInUnknown(parsed);
          if (found) return { kind: 'path', value: found };
        } catch {
          // fall through to regex scan
        }
      }
      const uriMatch = /file:\/\/[^\s"'<>]+/i.exec(raw);
      if (uriMatch?.[0]) {
        const norm = normalizeDroppedPath(uriMatch[0]);
        if (norm) return { kind: 'path', value: norm };
      }
      const winMatch = /[a-zA-Z]:[\\/][^\r\n"'<>]+?\.(?:png|jpe?g|webp|gif|bmp|pdf)/i.exec(raw);
      if (winMatch?.[0]) {
        return { kind: 'path', value: winMatch[0].trim() };
      }
    }
  }

  return null;
}

function findPathInUnknown(val: unknown, depth = 0): string | null {
  if (depth > 5 || val == null) return null;
  if (typeof val === 'string') {
    const norm = normalizeDroppedPath(val);
    if (norm && (detectKindFromName(norm) || /^file:\/\//i.test(val.trim()))) {
      return norm;
    }
    return null;
  }
  if (Array.isArray(val)) {
    for (const item of val) {
      const hit = findPathInUnknown(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof val === 'object') {
    for (const v of Object.values(val as Record<string, unknown>)) {
      const hit = findPathInUnknown(v, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

export function getAnnotationBounds(item: AnnotationItem): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  if ((item.type === 'pen' || item.type === 'mask') && item.points && item.points.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of item.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
    return { minX, minY, maxX, maxY };
  }
  if (item.type === 'pin' || item.type === 'text') {
    const px = item.px ?? item.x ?? 0;
    const py = item.py ?? item.y ?? 0;
    return { minX: px, minY: py, maxX: px, maxY: py };
  }
  const x1 = item.x ?? 0;
  const y1 = item.y ?? 0;
  const x2 = item.x2 ?? x1;
  const y2 = item.y2 ?? y1;
  return {
    minX: Math.min(x1, x2),
    minY: Math.min(y1, y2),
    maxX: Math.max(x1, x2),
    maxY: Math.max(y1, y2),
  };
}

export function summarizeAnnotations(
  annotations: AnnotationItem[],
  width: number,
  height: number,
): ExportAnnotationSummary[] {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const clampPct = (v: number) => Math.max(0, Math.min(100, Math.round(v * 10) / 10));

  return annotations.map((item) => {
    const b = getAnnotationBounds(item);
    const x = clampPct((b.minX / safeW) * 100);
    const y = clampPct((b.minY / safeH) * 100);
    const w = clampPct(((b.maxX - b.minX) / safeW) * 100);
    const h = clampPct(((b.maxY - b.minY) / safeH) * 100);

    const summary: ExportAnnotationSummary = {
      num: item.num,
      type: item.type,
      color: item.color,
      text: item.text.trim(),
      bboxPct: { x, y, w, h },
    };

    if (item.type === 'arrow') {
      summary.pointPct = {
        x: clampPct(((item.x2 ?? item.x ?? 0) / safeW) * 100),
        y: clampPct(((item.y2 ?? item.y ?? 0) / safeH) * 100),
      };
    } else if (item.type === 'pin' || item.type === 'text') {
      summary.pointPct = {
        x: clampPct(((item.px ?? item.x ?? 0) / safeW) * 100),
        y: clampPct(((item.py ?? item.y ?? 0) / safeH) * 100),
      };
    }
    return summary;
  });
}
