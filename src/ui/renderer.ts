import { getAnnotationBounds, type AnnotationItem } from '../shared/types.js';

export interface RenderOptions {
  selectedId?: string | null;
  showBadges: boolean;
  isExport?: boolean;
}

/**
 * Compute proportional UI scale based on native image dimensions so strokes and
 * numbered badges remain crisp and readable from 600px screenshots up to 4K renders.
 */
export function computeVisualScale(imgW: number, imgH: number): number {
  const ref = Math.min(imgW, imgH);
  return Math.max(0.85, Math.min(4.2, ref / 820));
}

function drawContrastStroke(
  ctx: CanvasRenderingContext2D,
  color: string,
  lineWidth: number,
  drawPath: () => void,
) {
  // Subtle halo behind stroke for readability on both dark & light backgrounds
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color.toLowerCase() === '#ffffff' ? 'rgba(0,0,0,0.65)' : 'rgba(255,255,255,0.82)';
  ctx.lineWidth = lineWidth + Math.max(2, lineWidth * 0.45);
  drawPath();
  ctx.stroke();

  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  drawPath();
  ctx.stroke();
  ctx.restore();
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  lineWidth: number,
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 2) return;

  const angle = Math.atan2(dy, dx);
  const headLen = Math.max(lineWidth * 3.8, 16);
  const wingAngle = Math.PI / 6.5;

  const p1x = x2 - headLen * Math.cos(angle - wingAngle);
  const p1y = y2 - headLen * Math.sin(angle - wingAngle);
  const p2x = x2 - headLen * Math.cos(angle + wingAngle);
  const p2y = y2 - headLen * Math.sin(angle + wingAngle);

  const shaftEndX = x2 - headLen * 0.65 * Math.cos(angle);
  const shaftEndY = y2 - headLen * 0.65 * Math.sin(angle);

  drawContrastStroke(ctx, color, lineWidth, () => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(shaftEndX, shaftEndY);
  });

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(p1x, p1y);
  ctx.lineTo(p2x, p2y);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.88)';
  ctx.lineWidth = Math.max(2, lineWidth * 0.45);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawBadgeAndLabel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  num: number,
  color: string,
  text: string,
  scale: number,
  imgW: number,
  imgH: number,
) {
  const radius = Math.round(14 * scale);
  const cx = Math.max(radius + 4, Math.min(imgW - radius - 4, x));
  const cy = Math.max(radius + 4, Math.min(imgH - radius - 4, y));

  ctx.save();
  // Drop shadow
  ctx.shadowColor = 'rgba(0,0,0,0.32)';
  ctx.shadowBlur = 5 * scale;
  ctx.shadowOffsetY = 1.5 * scale;

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.lineWidth = Math.max(2, 2.4 * scale);
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${Math.round(14 * scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(num), cx, cy + 0.5 * scale);

  // Draw optional short callout pill right next to the badge
  const trimmed = text.trim();
  if (trimmed) {
    const labelText = trimmed.length > 38 ? `${trimmed.slice(0, 37)}…` : trimmed;
    const fontSize = Math.round(13 * scale);
    ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif`;
    const textW = ctx.measureText(labelText).width;
    const padX = 8 * scale;
    const pillW = textW + padX * 2;
    const pillH = Math.round(24 * scale);
    const gap = 6 * scale;

    let pillX = cx + radius + gap;
    if (pillX + pillW > imgW - 6) {
      pillX = Math.max(6, cx - radius - gap - pillW);
    }
    const pillY = Math.max(6, Math.min(imgH - pillH - 6, cy - pillH / 2));

    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 6 * scale);
    ctx.fillStyle = 'rgba(20, 20, 24, 0.86)';
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, 1.5 * scale);
    ctx.strokeStyle = color;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, pillX + padX, pillY + pillH / 2 + 0.5 * scale);
  }
  ctx.restore();
}

function getBadgeAnchor(item: AnnotationItem): { x: number; y: number } {
  if (item.type === 'pin' || item.type === 'text') {
    return { x: item.px ?? item.x ?? 0, y: item.py ?? item.y ?? 0 };
  }
  if (item.type === 'arrow') {
    return { x: item.x ?? 0, y: item.y ?? 0 };
  }
  if ((item.type === 'pen' || item.type === 'mask') && item.points && item.points.length > 0) {
    return { x: item.points[0].x, y: item.points[0].y };
  }
  const b = getAnnotationBounds(item);
  return { x: b.minX, y: b.minY };
}

export function drawAnnotations(
  ctx: CanvasRenderingContext2D,
  annotations: AnnotationItem[],
  imgW: number,
  imgH: number,
  options: RenderOptions,
) {
  const scale = computeVisualScale(imgW, imgH);

  for (const item of annotations) {
    const lw = Math.max(2, item.strokeWidth * scale);

    if (item.type === 'mask' && item.points && item.points.length > 0) {
      const maskW = Math.max(18, item.strokeWidth * 6 * scale);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(217, 70, 239, 0.42)';
      ctx.lineWidth = maskW;
      ctx.beginPath();
      ctx.moveTo(item.points[0].x, item.points[0].y);
      for (let i = 1; i < item.points.length; i++) {
        ctx.lineTo(item.points[i].x, item.points[i].y);
      }
      if (item.points.length === 1) {
        ctx.lineTo(item.points[0].x + 0.5, item.points[0].y + 0.5);
      }
      ctx.stroke();
      ctx.restore();
    } else if (item.type === 'pen' && item.points && item.points.length > 0) {
      drawContrastStroke(ctx, item.color, lw, () => {
        ctx.beginPath();
        ctx.moveTo(item.points![0].x, item.points![0].y);
        for (let i = 1; i < item.points!.length; i++) {
          ctx.lineTo(item.points![i].x, item.points![i].y);
        }
        if (item.points!.length === 1) {
          ctx.lineTo(item.points![0].x + 0.5, item.points![0].y + 0.5);
        }
      });
    } else if (item.type === 'rect') {
      const b = getAnnotationBounds(item);
      const w = b.maxX - b.minX;
      const h = b.maxY - b.minY;
      drawContrastStroke(ctx, item.color, lw, () => {
        ctx.beginPath();
        ctx.roundRect(b.minX, b.minY, w, h, 4 * scale);
      });
    } else if (item.type === 'ellipse') {
      const b = getAnnotationBounds(item);
      const cx = (b.minX + b.maxX) / 2;
      const cy = (b.minY + b.maxY) / 2;
      const rx = Math.max(1, (b.maxX - b.minX) / 2);
      const ry = Math.max(1, (b.maxY - b.minY) / 2);
      drawContrastStroke(ctx, item.color, lw, () => {
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      });
    } else if (item.type === 'arrow') {
      drawArrow(
        ctx,
        item.x ?? 0,
        item.y ?? 0,
        item.x2 ?? item.x ?? 0,
        item.y2 ?? item.y ?? 0,
        item.color,
        lw,
      );
    } else if (item.type === 'text') {
      const px = item.px ?? item.x ?? 0;
      const py = item.py ?? item.y ?? 0;
      const label = item.text.trim() || `批注 ${item.num}`;
      const fontSize = Math.round(16 * scale);
      ctx.save();
      ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif`;
      const tw = ctx.measureText(label).width;
      const padX = 10 * scale;
      const padY = 6 * scale;
      const bx = Math.max(4, Math.min(imgW - tw - padX * 2 - 4, px));
      const by = Math.max(4, Math.min(imgH - fontSize - padY * 2 - 4, py - fontSize / 2));

      ctx.beginPath();
      ctx.roundRect(bx, by, tw + padX * 2, fontSize + padY * 2, 7 * scale);
      ctx.fillStyle = 'rgba(20, 20, 24, 0.86)';
      ctx.fill();
      ctx.lineWidth = Math.max(2, 2 * scale);
      ctx.strokeStyle = item.color;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx + padX, by + (fontSize + padY * 2) / 2);
      ctx.restore();
    }

    // Numbered badge (always shown for pin; shown for shapes when showBadges is on)
    const shouldDrawBadge =
      item.type === 'pin' || (item.type !== 'text' && options.showBadges && item.showBadge !== false);

    if (shouldDrawBadge && item.num > 0) {
      const anchor = getBadgeAnchor(item);
      drawBadgeAndLabel(
        ctx,
        anchor.x,
        anchor.y,
        item.num,
        item.type === 'mask' ? '#c026d3' : item.color,
        item.text,
        scale,
        imgW,
        imgH,
      );
    }

    // Selection highlight ring (screen only, never in export)
    if (!options.isExport && options.selectedId && options.selectedId === item.id) {
      const b = getAnnotationBounds(item);
      const pad = 16 * scale;
      ctx.save();
      ctx.strokeStyle = '#3b82f6';
      ctx.lineWidth = Math.max(2, 2 * scale);
      ctx.setLineDash([6 * scale, 4 * scale]);
      ctx.strokeRect(
        b.minX - pad,
        b.minY - pad,
        Math.max(pad * 2, b.maxX - b.minX + pad * 2),
        Math.max(pad * 2, b.maxY - b.minY + pad * 2),
      );
      ctx.restore();
    }
  }
}

export function hitTestAnnotation(
  annotations: AnnotationItem[],
  ix: number,
  iy: number,
  imgW: number,
  imgH: number,
): AnnotationItem | null {
  const scale = computeVisualScale(imgW, imgH);
  const hitPad = 20 * scale;

  for (let i = annotations.length - 1; i >= 0; i--) {
    const item = annotations[i];
    const anchor = getBadgeAnchor(item);
    if (Math.hypot(ix - anchor.x, iy - anchor.y) <= hitPad) {
      return item;
    }
    const b = getAnnotationBounds(item);
    if (
      ix >= b.minX - hitPad &&
      ix <= b.maxX + hitPad &&
      iy >= b.minY - hitPad &&
      iy <= b.maxY + hitPad
    ) {
      return item;
    }
  }
  return null;
}

export function translateAnnotation(item: AnnotationItem, dx: number, dy: number): void {
  if (item.points) {
    for (const pt of item.points) {
      pt.x += dx;
      pt.y += dy;
    }
  }
  if (typeof item.x === 'number') item.x += dx;
  if (typeof item.y === 'number') item.y += dy;
  if (typeof item.x2 === 'number') item.x2 += dx;
  if (typeof item.y2 === 'number') item.y2 += dy;
  if (typeof item.px === 'number') item.px += dx;
  if (typeof item.py === 'number') item.py += dy;
}

export function renderExportPng(
  img: HTMLImageElement,
  annotations: AnnotationItem[],
  showBadges: boolean,
): string {
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  drawAnnotations(ctx, annotations, canvas.width, canvas.height, {
    selectedId: null,
    showBadges,
    isExport: true,
  });
  return canvas.toDataURL('image/png');
}

export function renderMaskPng(
  imgW: number,
  imgH: number,
  annotations: AnnotationItem[],
): string | undefined {
  const masks = annotations.filter((a) => a.type === 'mask' && a.points && a.points.length > 0);
  if (masks.length === 0) return undefined;

  const canvas = document.createElement('canvas');
  canvas.width = imgW;
  canvas.height = imgH;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, imgW, imgH);

  const scale = computeVisualScale(imgW, imgH);
  ctx.strokeStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const item of masks) {
    ctx.lineWidth = Math.max(18, item.strokeWidth * 6 * scale);
    ctx.beginPath();
    ctx.moveTo(item.points![0].x, item.points![0].y);
    for (let i = 1; i < item.points!.length; i++) {
      ctx.lineTo(item.points![i].x, item.points![i].y);
    }
    if (item.points!.length === 1) {
      ctx.lineTo(item.points![0].x + 0.5, item.points![0].y + 0.5);
    }
    ctx.stroke();
  }
  return canvas.toDataURL('image/png');
}
