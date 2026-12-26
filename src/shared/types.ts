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
  width: number;
  height: number;
  annotations: AnnotationItem[];
  summaryNote: string;
  updatedAt: string;
}

export interface WorkspaceImageEntry {
  path: string;
  relPath: string;
  name: string;
  folder: string;
  size: number;
  mtimeMs: number;
}

export interface ExportResultPayload {
  exportId: string;
  exportDir: string;
  originalPath: string;
  annotatedPath: string;
  maskPath?: string;
  jsonPath: string;
  markdownPath: string;
  markdownSummary: string;
  label: string;
  annotationCount: number;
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
