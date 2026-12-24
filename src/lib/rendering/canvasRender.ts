import type { RenderWarning } from '../../types/generation';
import type {
  CanonicalDimensions,
  PhysicalDimensions,
  TemplateElement,
  TemplatePage,
} from '../../types/template';
import { computeImagePlacementRect, getExportPixelDimensions, ptToCanonical } from '../units/convert';
import {
  computeBackgroundPlacementRect,
  getSortedVisibleElements,
  resolveElementQr,
  resolveElementText,
} from './resolve';

export type DrawableImage = ImageBitmap | HTMLImageElement | HTMLCanvasElement | OffscreenCanvas;
export type AnyCanvasContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function getDrawableSize(img: DrawableImage): { width: number; height: number } {
  if ('naturalWidth' in img) {
    return { width: img.naturalWidth || img.width, height: img.naturalHeight || img.height };
  }
  return { width: img.width, height: img.height };
}

export interface CanvasRenderOptions {
  page: TemplatePage;
  pageIndex: number;
  physical: PhysicalDimensions;
  canonical: CanonicalDimensions;
  values: Record<string, string>;
  mode: 'editor' | 'preview' | 'export';
  dpi: number;
  backgroundImage?: DrawableImage | null;
  staticImages: Map<string, DrawableImage>;
  photoImage?: DrawableImage | null;
  renderQr: (
    content: string,
    sizePx: number,
    options: {
      foreground: string;
      background: string;
      margin: number;
      errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H';
    },
  ) => Promise<DrawableImage>;
  skipBackground?: boolean;
}

export function traceRoundedRect(
  ctx: AnyCanvasContext,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapParagraph(ctx: AnyCanvasContext, paragraph: string, maxWidth: number): string[] {
  if (!paragraph) return [''];
  const words = paragraph.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        // Hard-break a single overlong word
        let chunk = '';
        for (const char of word) {
          const next = chunk + char;
          if (ctx.measureText(next).width > maxWidth && chunk) {
            lines.push(chunk);
            chunk = char;
          } else {
            chunk = next;
          }
        }
        current = chunk;
      }
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

export interface TextLayoutResult {
  fontSizePx: number;
  lines: string[];
  lineHeightPx: number;
  overflowed: boolean;
}

export function layoutTextInBox(
  ctx: AnyCanvasContext,
  text: string,
  boxWidth: number,
  boxHeight: number,
  style: TemplateElement['style'],
): TextLayoutResult {
  const baseFontSizePx = ptToCanonical(style.fontSizePt ?? 14);
  const fontFamily = style.fontFamily ?? 'Inter Variable, sans-serif';
  const fontWeight = style.fontWeight ?? '400';
  const fontStyle = style.fontStyle ?? 'normal';
  const lineHeightFactor = style.lineHeight ?? 1.2;
  const wordWrap = style.wordWrap !== false;
  const overflow = style.overflow ?? 'shrink';

  const setFont = (sizePx: number) => {
    ctx.font = `${fontStyle} ${fontWeight} ${sizePx}px ${fontFamily}`;
  };

  const measureForSize = (sizePx: number): { lines: string[]; lineHeightPx: number; fits: boolean } => {
    setFont(sizePx);
    const lineHeightPx = sizePx * lineHeightFactor;
    const paragraphs = text.split(/\r?\n/);
    const lines: string[] = [];
    for (const p of paragraphs) {
      if (wordWrap) {
        lines.push(...wrapParagraph(ctx, p, Math.max(1, boxWidth)));
      } else {
        lines.push(p);
      }
    }
    const maxLineW = lines.reduce((m, l) => Math.max(m, ctx.measureText(l).width), 0);
    const totalH = lines.length * lineHeightPx;
    const fits = maxLineW <= boxWidth + 0.5 && totalH <= boxHeight + 0.5;
    return { lines, lineHeightPx, fits };
  };

  let fontSizePx = baseFontSizePx;
  let result = measureForSize(fontSizePx);

  if (!result.fits && overflow === 'shrink') {
    const minSizePx = ptToCanonical(4);
    let stepSize = fontSizePx;
    while (stepSize > minSizePx) {
      stepSize = Math.max(minSizePx, stepSize - 0.5);
      const attempt = measureForSize(stepSize);
      result = attempt;
      fontSizePx = stepSize;
      if (attempt.fits) break;
    }
    return {
      fontSizePx,
      lines: result.lines,
      lineHeightPx: result.lineHeightPx,
      overflowed: !result.fits,
    };
  }

  if (!result.fits && overflow === 'truncate') {
    setFont(fontSizePx);
    const maxLines = Math.max(1, Math.floor(boxHeight / result.lineHeightPx));
    const clipped = result.lines.slice(0, maxLines);
    const lastIdx = clipped.length - 1;
    let lastLine = clipped[lastIdx] ?? '';
    const ellipsis = '…';
    if (result.lines.length > maxLines || ctx.measureText(lastLine).width > boxWidth) {
      while (lastLine.length > 0 && ctx.measureText(lastLine + ellipsis).width > boxWidth) {
        lastLine = lastLine.slice(0, -1);
      }
      clipped[lastIdx] = lastLine.trimEnd() + ellipsis;
    }
    return {
      fontSizePx,
      lines: clipped,
      lineHeightPx: result.lineHeightPx,
      overflowed: true,
    };
  }

  return {
    fontSizePx,
    lines: result.lines,
    lineHeightPx: result.lineHeightPx,
    overflowed: !result.fits,
  };
}

export function drawTextElement(
  ctx: AnyCanvasContext,
  element: TemplateElement,
  text: string,
  pageIndex: number,
): RenderWarning | null {
  if (!text) return null;
  const style = element.style;
  const layout = layoutTextInBox(ctx, text, element.width, element.height, style);
  const fontFamily = style.fontFamily ?? 'Inter Variable, sans-serif';
  const fontWeight = style.fontWeight ?? '400';
  const fontStyle = style.fontStyle ?? 'normal';
  const textAlign = style.textAlign ?? 'left';
  const verticalAlign = style.verticalAlign ?? 'top';

  ctx.save();
  ctx.translate(element.x, element.y);
  ctx.rotate((element.rotation * Math.PI) / 180);
  ctx.globalAlpha = style.opacity ?? 1;

  if (style.overflow === 'truncate' || style.overflow === 'shrink') {
    ctx.beginPath();
    ctx.rect(-2, -2, element.width + 4, element.height + 4);
    ctx.clip();
  }

  ctx.font = `${fontStyle} ${fontWeight} ${layout.fontSizePx}px ${fontFamily}`;
  ctx.fillStyle = style.color ?? '#0f172a';
  ctx.textBaseline = 'top';
  ctx.textAlign = textAlign;

  if ('letterSpacing' in ctx && typeof style.letterSpacing === 'number') {
    (ctx as CanvasRenderingContext2D).letterSpacing = `${style.letterSpacing}px`;
  }

  const totalTextHeight = layout.lines.length * layout.lineHeightPx;
  let startY = 0;
  if (verticalAlign === 'middle') {
    startY = Math.max(0, (element.height - totalTextHeight) / 2);
  } else if (verticalAlign === 'bottom') {
    startY = Math.max(0, element.height - totalTextHeight);
  }

  const anchorX =
    textAlign === 'center' ? element.width / 2 : textAlign === 'right' ? element.width : 0;

  for (let i = 0; i < layout.lines.length; i++) {
    const lineY = startY + i * layout.lineHeightPx + (layout.lineHeightPx - layout.fontSizePx) * 0.15;
    ctx.fillText(layout.lines[i], anchorX, lineY);
  }

  ctx.restore();

  if (layout.overflowed && (style.overflow === 'warn' || style.overflow === 'wrap' || style.overflow === 'shrink')) {
    return {
      elementId: element.id,
      fieldKey: element.fieldKey,
      pageIndex,
      code: 'overflow',
      message: `Text in "${element.name}" overflows its bounding box (${text.slice(0, 32)}${text.length > 32 ? '…' : ''}).`,
    };
  }
  return null;
}

export function drawShapeElement(ctx: AnyCanvasContext, element: TemplateElement): void {
  const style = element.style;
  const kind = style.shapeKind ?? 'rect';
  ctx.save();
  ctx.translate(element.x, element.y);
  ctx.rotate((element.rotation * Math.PI) / 180);
  ctx.globalAlpha = style.opacity ?? 1;

  if (kind === 'line') {
    ctx.beginPath();
    ctx.moveTo(0, element.height / 2);
    ctx.lineTo(element.width, element.height / 2);
    ctx.strokeStyle = style.stroke ?? style.fill ?? '#4f46e5';
    ctx.lineWidth = Math.max(1, style.strokeWidth ?? 2);
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (kind === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(
      element.width / 2,
      element.height / 2,
      element.width / 2,
      element.height / 2,
      0,
      0,
      Math.PI * 2,
    );
  } else {
    const radius = kind === 'rounded_rect' ? (style.cornerRadius ?? 12) : (style.cornerRadius ?? 0);
    traceRoundedRect(ctx, 0, 0, element.width, element.height, radius);
  }

  if (style.fill && style.fill !== 'transparent') {
    ctx.fillStyle = style.fill;
    ctx.fill();
  }
  if (style.stroke && (style.strokeWidth ?? 0) > 0) {
    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = style.strokeWidth ?? 1;
    ctx.stroke();
  }
  ctx.restore();
}

export function drawImageElement(
  ctx: AnyCanvasContext,
  element: TemplateElement,
  image: DrawableImage | null | undefined,
  mode: 'editor' | 'preview' | 'export',
  pageIndex: number,
): RenderWarning | null {
  const style = element.style;
  const radius = style.cornerRadius ?? 0;

  ctx.save();
  ctx.translate(element.x, element.y);
  ctx.rotate((element.rotation * Math.PI) / 180);
  ctx.globalAlpha = style.opacity ?? 1;

  traceRoundedRect(ctx, 0, 0, element.width, element.height, radius);
  ctx.save();
  ctx.clip();

  if (image) {
    const { width: srcW, height: srcH } = getDrawableSize(image);
    const rect = computeImagePlacementRect(
      srcW,
      srcH,
      element.width,
      element.height,
      style.imageFit ?? (element.mode === 'dynamic' ? 'cover' : 'contain'),
    );
    if (style.fill && style.fill !== 'transparent' && style.imageFit === 'contain') {
      ctx.fillStyle = style.fill;
      ctx.fillRect(0, 0, element.width, element.height);
    }
    ctx.drawImage(image as CanvasImageSource, rect.sx, rect.sy, rect.sw, rect.sh, rect.dx, rect.dy, rect.dw, rect.dh);
  } else if (mode !== 'export') {
    ctx.fillStyle = style.fill ?? '#e2e8f0';
    ctx.fillRect(0, 0, element.width, element.height);
    ctx.fillStyle = '#64748b';
    ctx.font = `500 ${Math.max(10, Math.min(14, element.width * 0.12))}px Inter Variable, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(element.mode === 'dynamic' ? 'No Photo' : 'No Image', element.width / 2, element.height / 2);
  }

  ctx.restore();

  if (style.stroke && (style.strokeWidth ?? 0) > 0) {
    traceRoundedRect(ctx, 0, 0, element.width, element.height, radius);
    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = style.strokeWidth ?? 1;
    ctx.stroke();
  }

  ctx.restore();

  if (!image) {
    return {
      elementId: element.id,
      fieldKey: element.fieldKey,
      pageIndex,
      code: element.mode === 'dynamic' ? 'missing_photo' : 'missing_asset',
      message:
        element.mode === 'dynamic'
          ? `Photo missing for "${element.name}".`
          : `Static image asset missing for "${element.name}".`,
    };
  }
  return null;
}

export async function renderPageToCanvasContext(
  ctx: AnyCanvasContext,
  canvasWidthPx: number,
  canvasHeightPx: number,
  options: CanvasRenderOptions,
): Promise<RenderWarning[]> {
  const warnings: RenderWarning[] = [];
  const scaleX = canvasWidthPx / options.canonical.width;
  const scaleY = canvasHeightPx / options.canonical.height;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvasWidthPx, canvasHeightPx);

  if (!options.skipBackground) {
    ctx.fillStyle = options.page.background.color || '#ffffff';
    ctx.fillRect(0, 0, canvasWidthPx, canvasHeightPx);
  }

  ctx.scale(scaleX, scaleY);

  // Draw background image
  if (!options.skipBackground && options.backgroundImage) {
    const { width: srcW, height: srcH } = getDrawableSize(options.backgroundImage);
    const rect = computeBackgroundPlacementRect(
      srcW,
      srcH,
      options.canonical.width,
      options.canonical.height,
      options.page.background.placement,
    );
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, options.canonical.width, options.canonical.height);
    ctx.clip();
    ctx.drawImage(
      options.backgroundImage as CanvasImageSource,
      rect.sx,
      rect.sy,
      rect.sw,
      rect.sh,
      rect.dx,
      rect.dy,
      rect.dw,
      rect.dh,
    );
    ctx.restore();
  }

  // Draw sorted visible elements
  const elements = getSortedVisibleElements(options.page);
  for (const el of elements) {
    if (el.type === 'shape') {
      drawShapeElement(ctx, el);
    } else if (el.type === 'text') {
      const text = resolveElementText(el, options.values, options.mode);
      const warn = drawTextElement(ctx, el, text, options.pageIndex);
      if (warn) warnings.push(warn);
    } else if (el.type === 'image') {
      const img = el.mode === 'dynamic' ? options.photoImage : el.assetId ? options.staticImages.get(el.assetId) : null;
      const warn = drawImageElement(ctx, el, img, options.mode, options.pageIndex);
      if (warn) warnings.push(warn);
    } else if (el.type === 'qrcode') {
      const { content, warnings: qrWarnings } = resolveElementQr(el, options.values, options.mode);
      for (const w of qrWarnings) {
        warnings.push({ ...w, pageIndex: options.pageIndex });
      }
      if (content) {
        const pxSize = Math.max(
          96,
          Math.round(Math.max(el.width, el.height) * Math.max(scaleX, scaleY)),
        );
        const qrImg = await options.renderQr(content, pxSize, {
          foreground: el.style.qrForeground ?? '#0f172a',
          background: el.style.qrBackground ?? '#ffffff',
          margin: el.style.qrMargin ?? 2,
          errorCorrectionLevel: el.style.qrErrorCorrection ?? 'M',
        });
        ctx.save();
        ctx.translate(el.x, el.y);
        ctx.rotate((el.rotation * Math.PI) / 180);
        ctx.globalAlpha = el.style.opacity ?? 1;
        if ((el.style.cornerRadius ?? 0) > 0) {
          traceRoundedRect(ctx, 0, 0, el.width, el.height, el.style.cornerRadius ?? 0);
          ctx.clip();
        }
        ctx.drawImage(qrImg as CanvasImageSource, 0, 0, el.width, el.height);
        ctx.restore();
        if ('close' in qrImg && typeof qrImg.close === 'function') {
          qrImg.close();
        }
      }
    }
  }

  ctx.restore();
  return warnings;
}

export async function renderPageToBlob(
  options: CanvasRenderOptions,
  format: 'png' | 'jpg',
  jpgQuality = 0.92,
): Promise<{ blob: Blob; warnings: RenderWarning[]; width: number; height: number }> {
  const { width, height } = getExportPixelDimensions(options.physical, options.dpi);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to acquire 2D rendering context.');

  const warnings = await renderPageToCanvasContext(ctx, width, height, options);
  const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode rendered image.'))),
      mime,
      format === 'jpg' ? jpgQuality : undefined,
    );
  });

  // Eagerly release backing buffer memory
  canvas.width = 0;
  canvas.height = 0;
  return { blob, warnings, width, height };
}

/**
 * Renders a single text element to a transparent high-DPI PNG blob.
 * Used as a faithful fallback in PDF export when a text string uses
 * non-WinAnsi Unicode characters or custom fonts.
 */
export async function renderSingleElementToPngBlob(
  element: TemplateElement,
  text: string,
  dpi: number,
  canonicalDpi = 96,
): Promise<{ blob: Blob; widthPx: number; heightPx: number }> {
  const scale = dpi / canonicalDpi;
  // Padding accommodates descenders/overflow slightly without clipping
  const padCanonical = 8;
  const w = Math.max(16, Math.round((element.width + padCanonical * 2) * scale));
  const h = Math.max(16, Math.round((element.height + padCanonical * 2) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to acquire 2D context for text fallback.');
  ctx.scale(scale, scale);

  const localEl: TemplateElement = {
    ...element,
    x: padCanonical,
    y: padCanonical,
    rotation: 0,
  };
  drawTextElement(ctx, localEl, text, 0);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode text overlay.'))),
      'image/png',
    );
  });
  canvas.width = 0;
  canvas.height = 0;
  return { blob, widthPx: w, heightPx: h };
}
