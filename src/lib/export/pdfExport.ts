import type { PrintSheetConfig } from '../../types/generation';
import type {
  CanonicalDimensions,
  PhysicalDimensions,
  StoredAsset,
  TemplateDocument,
  TemplateElement,
  TemplatePage,
} from '../../types/template';
import { PRINT_SHEET_PRESETS } from '../templates/presets';
import { CANONICAL_DPI, canonicalToPt, mmToPt, ptToCanonical } from '../units/convert';
import { renderQrToCanvas } from '../qr/generate';
import { layoutTextInBox, renderSingleElementToPngBlob, traceRoundedRect } from '../rendering/canvasRender';
import {
  computeBackgroundPlacementRect,
  getSortedVisibleElements,
  hexToRgbNormalized,
  isWinAnsiSupported,
  resolveElementQr,
  resolveElementText,
} from '../rendering/resolve';

export interface PdfRenderAssets {
  byId: Map<string, StoredAsset>;
}

interface PdfFontBundle {
  helvetica: import('pdf-lib').PDFFont;
  helveticaBold: import('pdf-lib').PDFFont;
  helveticaOblique: import('pdf-lib').PDFFont;
  helveticaBoldOblique: import('pdf-lib').PDFFont;
  times: import('pdf-lib').PDFFont;
  timesBold: import('pdf-lib').PDFFont;
  timesItalic: import('pdf-lib').PDFFont;
  timesBoldItalic: import('pdf-lib').PDFFont;
  courier: import('pdf-lib').PDFFont;
  courierBold: import('pdf-lib').PDFFont;
}

async function embedStandardFonts(
  pdfDoc: import('pdf-lib').PDFDocument,
  StandardFonts: typeof import('pdf-lib').StandardFonts,
): Promise<PdfFontBundle> {
  return {
    helvetica: await pdfDoc.embedFont(StandardFonts.Helvetica),
    helveticaBold: await pdfDoc.embedFont(StandardFonts.HelveticaBold),
    helveticaOblique: await pdfDoc.embedFont(StandardFonts.HelveticaOblique),
    helveticaBoldOblique: await pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique),
    times: await pdfDoc.embedFont(StandardFonts.TimesRoman),
    timesBold: await pdfDoc.embedFont(StandardFonts.TimesRomanBold),
    timesItalic: await pdfDoc.embedFont(StandardFonts.TimesRomanItalic),
    timesBoldItalic: await pdfDoc.embedFont(StandardFonts.TimesRomanBoldItalic),
    courier: await pdfDoc.embedFont(StandardFonts.Courier),
    courierBold: await pdfDoc.embedFont(StandardFonts.CourierBold),
  };
}

function pickPdfFont(el: TemplateElement, fonts: PdfFontBundle): import('pdf-lib').PDFFont {
  const family = (el.style.fontFamily ?? '').toLowerCase();
  const isBold = Number(el.style.fontWeight ?? '400') >= 600;
  const isItalic = el.style.fontStyle === 'italic';

  if (family.includes('courier') || family.includes('mono')) {
    return isBold ? fonts.courierBold : fonts.courier;
  }
  if (family.includes('merriweather') || family.includes('georgia') || family.includes('times') || family.includes('serif')) {
    if (isBold && isItalic) return fonts.timesBoldItalic;
    if (isBold) return fonts.timesBold;
    if (isItalic) return fonts.timesItalic;
    return fonts.times;
  }
  if (isBold && isItalic) return fonts.helveticaBoldOblique;
  if (isBold) return fonts.helveticaBold;
  if (isItalic) return fonts.helveticaOblique;
  return fonts.helvetica;
}

async function blobToEmbeddableImage(
  pdfDoc: import('pdf-lib').PDFDocument,
  blob: Blob,
  mimeType: string,
): Promise<import('pdf-lib').PDFImage> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (mimeType.includes('png')) {
    return pdfDoc.embedPng(bytes);
  }
  if (mimeType.includes('jpeg') || mimeType.includes('jpg')) {
    return pdfDoc.embedJpg(bytes);
  }
  // Convert webp or other image format to PNG via off-DOM canvas
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not convert image for PDF embedding.');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const pngBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG conversion failed.'))), 'image/png');
  });
  canvas.width = 0;
  canvas.height = 0;
  return pdfDoc.embedPng(new Uint8Array(await pngBlob.arrayBuffer()));
}

async function cropImageForElementToPngBytes(
  blob: Blob,
  targetWidthPx: number,
  targetHeightPx: number,
  fit: 'contain' | 'cover',
  cornerRadiusCanonical: number,
  scaleFactor: number,
  stroke?: string,
  strokeWidthCanonical?: number,
): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(blob);
  const w = Math.max(8, Math.round(targetWidthPx));
  const h = Math.max(8, Math.round(targetHeightPx));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize image crop canvas.');

  const r = cornerRadiusCanonical * scaleFactor;
  traceRoundedRect(ctx, 0, 0, w, h, r);
  ctx.save();
  ctx.clip();

  const srcRatio = bitmap.width / bitmap.height;
  const dstRatio = w / h;
  if (fit === 'cover') {
    let sw = bitmap.width;
    let sh = bitmap.height;
    let sx = 0;
    let sy = 0;
    if (srcRatio > dstRatio) {
      sw = bitmap.height * dstRatio;
      sx = (bitmap.width - sw) / 2;
    } else {
      sh = bitmap.width / dstRatio;
      sy = (bitmap.height - sh) / 2;
    }
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, w, h);
  } else {
    let dw = w;
    let dh = h;
    let dx = 0;
    let dy = 0;
    if (srcRatio > dstRatio) {
      dh = w / srcRatio;
      dy = (h - dh) / 2;
    } else {
      dw = h * srcRatio;
      dx = (w - dw) / 2;
    }
    ctx.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height, dx, dy, dw, dh);
  }
  ctx.restore();
  bitmap.close();

  if (stroke && (strokeWidthCanonical ?? 0) > 0) {
    traceRoundedRect(ctx, 0, 0, w, h, r);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = (strokeWidthCanonical ?? 1) * scaleFactor;
    ctx.stroke();
  }

  const outBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image PNG encode failed.'))), 'image/png');
  });
  canvas.width = 0;
  canvas.height = 0;
  return new Uint8Array(await outBlob.arrayBuffer());
}

/**
 * Helper: convert top-left canonical element coordinates (x, y, w, h, rotationDeg clockwise)
 * into pdf-lib's bottom-left origin coordinates and CCW rotation.
 */
function toPdfRectOrigin(
  elX: number,
  elY: number,
  elW: number,
  elH: number,
  rotationDeg: number,
  pageHeightPt: number,
): { x: number; y: number; wPt: number; hPt: number; angleDeg: number } {
  const xTopLeft = canonicalToPt(elX);
  const yTopLeft = pageHeightPt - canonicalToPt(elY);
  const wPt = canonicalToPt(elW);
  const hPt = canonicalToPt(elH);
  const rad = (rotationDeg * Math.PI) / 180;
  // Local bottom-left corner (0, -hPt) rotated by -rad in PDF space
  const x = xTopLeft - hPt * Math.sin(rad);
  const y = yTopLeft - hPt * Math.cos(rad);
  return { x, y, wPt, hPt, angleDeg: -rotationDeg };
}

export async function renderTemplatePageIntoPdfPage(
  pdfDoc: import('pdf-lib').PDFDocument,
  pdfPage: import('pdf-lib').PDFPage,
  page: TemplatePage,
  physical: PhysicalDimensions,
  canonical: CanonicalDimensions,
  values: Record<string, string>,
  assets: PdfRenderAssets,
  photoBlob: Blob | null,
  fonts: PdfFontBundle,
  options: {
    dpi: number;
    pdfTextMode: 'auto' | 'raster';
    offsetXPt?: number;
    offsetYPt?: number;
    embeddedImageCache: Map<string, import('pdf-lib').PDFImage>;
    embeddedPdfCache: Map<string, import('pdf-lib').PDFEmbeddedPage>;
  },
): Promise<void> {
  const { rgb, degrees } = await import('pdf-lib');
  const pageWPt = mmToPt(physical.widthMm);
  const pageHPt = mmToPt(physical.heightMm);
  const originX = options.offsetXPt ?? 0;
  const originY = options.offsetYPt ?? 0;

  // Clip content strictly to physical card/page bounds
  const { pushGraphicsState, popGraphicsState, rectangle, clip, endPath } = await import('pdf-lib');
  pdfPage.pushOperators(pushGraphicsState(), rectangle(originX, originY, pageWPt, pageHPt), clip(), endPath());

  // Background color
  const [bgR, bgG, bgB] = hexToRgbNormalized(page.background.color || '#ffffff', [1, 1, 1]);
  pdfPage.drawRectangle({
    x: originX,
    y: originY,
    width: pageWPt,
    height: pageHPt,
    color: rgb(bgR, bgG, bgB),
  });

  // Background PDF (vector preserved!) or Image
  if (page.background.kind === 'pdf' && page.background.assetId) {
    const asset = assets.byId.get(page.background.assetId);
    if (asset) {
      const pageIdx = page.background.pdfPageIndex ?? 0;
      const cacheKey = `${asset.id}:${pageIdx}`;
      let embeddedPage = options.embeddedPdfCache.get(cacheKey);
      if (!embeddedPage) {
        const bytes = new Uint8Array(await asset.blob.arrayBuffer());
        const [ep] = await pdfDoc.embedPdf(bytes, [pageIdx]);
        embeddedPage = ep;
        options.embeddedPdfCache.set(cacheKey, ep);
      }
      const rect = computeBackgroundPlacementRect(
        embeddedPage.width,
        embeddedPage.height,
        canonical.width,
        canonical.height,
        page.background.placement,
      );
      const scaleW = rect.dw / rect.sw;
      const scaleH = rect.dh / rect.sh;
      const drawXPt = originX + canonicalToPt(rect.dx - rect.sx * scaleW);
      const drawWPt = canonicalToPt(embeddedPage.width * scaleW);
      const drawHPt = canonicalToPt(embeddedPage.height * scaleH);
      const drawTopYPt = canonicalToPt(rect.dy - rect.sy * scaleH);
      pdfPage.drawPage(embeddedPage, {
        x: drawXPt,
        y: originY + pageHPt - drawTopYPt - drawHPt,
        width: drawWPt,
        height: drawHPt,
      });
    }
  } else if (page.background.kind === 'image' && page.background.assetId) {
    const asset = assets.byId.get(page.background.assetId);
    if (asset) {
      let pdfImg = options.embeddedImageCache.get(asset.id);
      if (!pdfImg) {
        pdfImg = await blobToEmbeddableImage(pdfDoc, asset.blob, asset.mimeType);
        options.embeddedImageCache.set(asset.id, pdfImg);
      }
      const rect = computeBackgroundPlacementRect(
        pdfImg.width,
        pdfImg.height,
        canonical.width,
        canonical.height,
        page.background.placement,
      );
      const scaleW = rect.dw / rect.sw;
      const scaleH = rect.dh / rect.sh;
      const drawXPt = originX + canonicalToPt(rect.dx - rect.sx * scaleW);
      const drawWPt = canonicalToPt(pdfImg.width * scaleW);
      const drawHPt = canonicalToPt(pdfImg.height * scaleH);
      const drawTopYPt = canonicalToPt(rect.dy - rect.sy * scaleH);
      pdfPage.drawImage(pdfImg, {
        x: drawXPt,
        y: originY + pageHPt - drawTopYPt - drawHPt,
        width: drawWPt,
        height: drawHPt,
      });
    }
  }

  // Elements
  const elements = getSortedVisibleElements(page);
  const dpiScale = options.dpi / CANONICAL_DPI;
  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');

  for (const el of elements) {
    if (el.type === 'shape') {
      const style = el.style;
      const opacity = style.opacity ?? 1;
      const pos = toPdfRectOrigin(el.x, el.y, el.width, el.height, el.rotation, pageHPt);
      const hasFill = style.fill && style.fill !== 'transparent';
      const hasStroke = style.stroke && (style.strokeWidth ?? 0) > 0;
      const [fr, fg, fb] = hasFill ? hexToRgbNormalized(style.fill!) : [0, 0, 0];
      const [sr, sg, sb] = hasStroke ? hexToRgbNormalized(style.stroke!) : [0, 0, 0];

      if (style.shapeKind === 'line') {
        const midY = canonicalToPt(el.y + el.height / 2);
        const startX = originX + canonicalToPt(el.x);
        const startY = originY + pageHPt - midY;
        const rad = (el.rotation * Math.PI) / 180;
        const lenPt = canonicalToPt(el.width);
        pdfPage.drawLine({
          start: { x: startX, y: startY },
          end: { x: startX + lenPt * Math.cos(rad), y: startY - lenPt * Math.sin(rad) },
          thickness: canonicalToPt(Math.max(1, style.strokeWidth ?? 2)),
          color: rgb(sr || fr, sg || fg, sb || fb),
          opacity,
        });
      } else if (style.shapeKind === 'ellipse') {
        const cx = originX + canonicalToPt(el.x + el.width / 2);
        const cy = originY + pageHPt - canonicalToPt(el.y + el.height / 2);
        pdfPage.drawEllipse({
          x: cx,
          y: cy,
          xScale: canonicalToPt(el.width / 2),
          yScale: canonicalToPt(el.height / 2),
          color: hasFill ? rgb(fr, fg, fb) : undefined,
          borderColor: hasStroke ? rgb(sr, sg, sb) : undefined,
          borderWidth: hasStroke ? canonicalToPt(style.strokeWidth ?? 1) : 0,
          opacity,
          borderOpacity: opacity,
        });
      } else if ((style.cornerRadius ?? 0) > 0) {
        // Use high-DPI transparent raster shape for clean rounded corners matching canvas
        const wPx = Math.max(4, Math.round(el.width * dpiScale));
        const hPx = Math.max(4, Math.round(el.height * dpiScale));
        const c = document.createElement('canvas');
        c.width = wPx;
        c.height = hPx;
        const cx = c.getContext('2d');
        if (cx) {
          cx.scale(dpiScale, dpiScale);
          traceRoundedRect(cx, 0, 0, el.width, el.height, style.cornerRadius ?? 0);
          if (hasFill) {
            cx.fillStyle = style.fill!;
            cx.fill();
          }
          if (hasStroke) {
            cx.strokeStyle = style.stroke!;
            cx.lineWidth = style.strokeWidth ?? 1;
            cx.stroke();
          }
          const b = await new Promise<Blob>((res, rej) =>
            c.toBlob((bl) => (bl ? res(bl) : rej(new Error('Shape encode failed'))), 'image/png'),
          );
          const pngImg = await pdfDoc.embedPng(new Uint8Array(await b.arrayBuffer()));
          pdfPage.drawImage(pngImg, {
            x: originX + pos.x,
            y: originY + pos.y,
            width: pos.wPt,
            height: pos.hPt,
            rotate: degrees(pos.angleDeg),
            opacity,
          });
        }
        c.width = 0;
        c.height = 0;
      } else {
        pdfPage.drawRectangle({
          x: originX + pos.x,
          y: originY + pos.y,
          width: pos.wPt,
          height: pos.hPt,
          rotate: degrees(pos.angleDeg),
          color: hasFill ? rgb(fr, fg, fb) : undefined,
          borderColor: hasStroke ? rgb(sr, sg, sb) : undefined,
          borderWidth: hasStroke ? canonicalToPt(style.strokeWidth ?? 1) : 0,
          opacity,
          borderOpacity: opacity,
        });
      }
      continue;
    }

    if (el.type === 'text') {
      const text = resolveElementText(el, values, 'export');
      if (!text) continue;
      const canUseVector = options.pdfTextMode === 'auto' && isWinAnsiSupported(text);

      if (canUseVector && measureCtx) {
        const font = pickPdfFont(el, fonts);
        const layout = layoutTextInBox(measureCtx, text, el.width, el.height, el.style);
        const fontSizePt = canonicalToPt(layout.fontSizePx);
        const lineHeightPt = canonicalToPt(layout.lineHeightPx);
        const [tr, tg, tb] = hexToRgbNormalized(el.style.color ?? '#0f172a');
        const totalTextHeightPt = layout.lines.length * lineHeightPt;
        const boxWPt = canonicalToPt(el.width);
        const boxHPt = canonicalToPt(el.height);
        const vAlign = el.style.verticalAlign ?? 'top';
        let startOffsetYPt = 0;
        if (vAlign === 'middle') {
          startOffsetYPt = Math.max(0, (boxHPt - totalTextHeightPt) / 2);
        } else if (vAlign === 'bottom') {
          startOffsetYPt = Math.max(0, boxHPt - totalTextHeightPt);
        }

        const rad = (el.rotation * Math.PI) / 180;
        const anchorTopX = originX + canonicalToPt(el.x);
        const anchorTopY = originY + pageHPt - canonicalToPt(el.y);

        for (let i = 0; i < layout.lines.length; i++) {
          const line = layout.lines[i];
          if (!line) continue;
          let lineW = 0;
          try {
            lineW = font.widthOfTextAtSize(line, fontSizePt);
          } catch {
            lineW = 0;
          }
          let localX = 0;
          if (el.style.textAlign === 'center') {
            localX = (boxWPt - lineW) / 2;
          } else if (el.style.textAlign === 'right') {
            localX = boxWPt - lineW;
          }
          // Distance downward from top-left box edge to text baseline
          const localDownY = startOffsetYPt + i * lineHeightPt + fontSizePt * 0.85;
          const drawX = anchorTopX + localX * Math.cos(rad) - localDownY * Math.sin(rad);
          const drawY = anchorTopY - localX * Math.sin(rad) - localDownY * Math.cos(rad);
          pdfPage.drawText(line, {
            x: drawX,
            y: drawY,
            size: fontSizePt,
            font,
            color: rgb(tr, tg, tb),
            opacity: el.style.opacity ?? 1,
            rotate: degrees(-el.rotation),
          });
        }
      } else {
        // High-resolution raster fallback for Unicode / non-WinAnsi / forced raster mode
        const padCanonical = 8;
        const { blob } = await renderSingleElementToPngBlob(el, text, options.dpi, CANONICAL_DPI);
        const pngImg = await pdfDoc.embedPng(new Uint8Array(await blob.arrayBuffer()));
        const drawW = el.width + padCanonical * 2;
        const drawH = el.height + padCanonical * 2;
        const rad = (el.rotation * Math.PI) / 180;
        const padPt = canonicalToPt(padCanonical);
        const topX = canonicalToPt(el.x) - padPt * Math.cos(rad) + padPt * Math.sin(rad);
        const topY = pageHPt - canonicalToPt(el.y) + padPt * Math.sin(rad) + padPt * Math.cos(rad);
        const wPt = canonicalToPt(drawW);
        const hPt = canonicalToPt(drawH);
        pdfPage.drawImage(pngImg, {
          x: originX + topX - hPt * Math.sin(rad),
          y: originY + topY - hPt * Math.cos(rad),
          width: wPt,
          height: hPt,
          rotate: degrees(-el.rotation),
          opacity: 1,
        });
      }
      continue;
    }

    if (el.type === 'image') {
      const sourceBlob =
        el.mode === 'dynamic'
          ? photoBlob
          : el.assetId
            ? (assets.byId.get(el.assetId)?.blob ?? null)
            : null;
      if (!sourceBlob) continue;

      const cacheKey = el.mode === 'static' && el.assetId ? `el:${el.id}:${el.assetId}` : null;
      let pdfImg = cacheKey ? options.embeddedImageCache.get(cacheKey) : undefined;
      if (!pdfImg) {
        const bytes = await cropImageForElementToPngBytes(
          sourceBlob,
          el.width * dpiScale,
          el.height * dpiScale,
          el.style.imageFit ?? (el.mode === 'dynamic' ? 'cover' : 'contain'),
          el.style.cornerRadius ?? 0,
          dpiScale,
          el.style.stroke,
          el.style.strokeWidth,
        );
        pdfImg = await pdfDoc.embedPng(bytes);
        if (cacheKey) options.embeddedImageCache.set(cacheKey, pdfImg);
      }

      const pos = toPdfRectOrigin(el.x, el.y, el.width, el.height, el.rotation, pageHPt);
      pdfPage.drawImage(pdfImg, {
        x: originX + pos.x,
        y: originY + pos.y,
        width: pos.wPt,
        height: pos.hPt,
        rotate: degrees(pos.angleDeg),
        opacity: el.style.opacity ?? 1,
      });
      continue;
    }

    if (el.type === 'qrcode') {
      const { content } = resolveElementQr(el, values, 'export');
      if (!content) continue;
      const qrPx = Math.max(180, Math.round(Math.max(el.width, el.height) * dpiScale));
      const qrCanvas = await renderQrToCanvas(content, qrPx, {
        foreground: el.style.qrForeground ?? '#0f172a',
        background: el.style.qrBackground ?? '#ffffff',
        margin: el.style.qrMargin ?? 2,
        errorCorrectionLevel: el.style.qrErrorCorrection ?? 'M',
      });
      const blob = await new Promise<Blob>((res, rej) =>
        qrCanvas.toBlob((b) => (b ? res(b) : rej(new Error('QR PNG encode failed'))), 'image/png'),
      );
      qrCanvas.width = 0;
      qrCanvas.height = 0;
      const pngImg = await pdfDoc.embedPng(new Uint8Array(await blob.arrayBuffer()));
      const pos = toPdfRectOrigin(el.x, el.y, el.width, el.height, el.rotation, pageHPt);
      pdfPage.drawImage(pngImg, {
        x: originX + pos.x,
        y: originY + pos.y,
        width: pos.wPt,
        height: pos.hPt,
        rotate: degrees(pos.angleDeg),
        opacity: el.style.opacity ?? 1,
      });
    }
  }

  measureCanvas.width = 0;
  measureCanvas.height = 0;
  pdfPage.pushOperators(popGraphicsState());
}

export async function generateSingleRecordPdfBytes(
  template: TemplateDocument,
  values: Record<string, string>,
  assets: PdfRenderAssets,
  photoBlob: Blob | null,
  options: { dpi: number; pdfTextMode: 'auto' | 'raster'; includeAllPages: boolean },
): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.create();
  const fonts = await embedStandardFonts(pdfDoc, StandardFonts);
  const embeddedImageCache = new Map<string, import('pdf-lib').PDFImage>();
  const embeddedPdfCache = new Map<string, import('pdf-lib').PDFEmbeddedPage>();

  const pageWPt = mmToPt(template.physical.widthMm);
  const pageHPt = mmToPt(template.physical.heightMm);
  const pagesToRender = options.includeAllPages ? template.pages : template.pages.slice(0, 1);

  for (const page of pagesToRender) {
    const pdfPage = pdfDoc.addPage([pageWPt, pageHPt]);
    await renderTemplatePageIntoPdfPage(
      pdfDoc,
      pdfPage,
      page,
      template.physical,
      template.canonical,
      values,
      assets,
      photoBlob,
      fonts,
      {
        dpi: options.dpi,
        pdfTextMode: options.pdfTextMode,
        embeddedImageCache,
        embeddedPdfCache,
      },
    );
  }

  return pdfDoc.save();
}

export async function createPdfContext(template: TemplateDocument) {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.create();
  const fonts = await embedStandardFonts(pdfDoc, StandardFonts);
  return {
    pdfDoc,
    fonts,
    pageWPt: mmToPt(template.physical.widthMm),
    pageHPt: mmToPt(template.physical.heightMm),
    embeddedImageCache: new Map<string, import('pdf-lib').PDFImage>(),
    embeddedPdfCache: new Map<string, import('pdf-lib').PDFEmbeddedPage>(),
  };
}

export function computePrintSheetGrid(
  cardPhysical: PhysicalDimensions,
  config: PrintSheetConfig,
): {
  sheetWidthPt: number;
  sheetHeightPt: number;
  cols: number;
  rows: number;
  perSheet: number;
  cardWPt: number;
  cardHPt: number;
  marginPt: number;
  gapXPt: number;
  gapYPt: number;
} {
  const preset = PRINT_SHEET_PRESETS[config.pagePreset];
  const sheetWidthPt = mmToPt(preset.widthMm);
  const sheetHeightPt = mmToPt(preset.heightMm);
  const cardWPt = mmToPt(cardPhysical.widthMm);
  const cardHPt = mmToPt(cardPhysical.heightMm);
  const marginPt = mmToPt(config.marginMm);
  const gapXPt = mmToPt(config.gapXMmm);
  const gapYPt = mmToPt(config.gapYMmm);

  const availW = sheetWidthPt - marginPt * 2;
  const availH = sheetHeightPt - marginPt * 2;
  const cols = availW >= cardWPt ? Math.floor((availW + gapXPt) / (cardWPt + gapXPt)) : 0;
  const rows = availH >= cardHPt ? Math.floor((availH + gapYPt) / (cardHPt + gapYPt)) : 0;

  return {
    sheetWidthPt,
    sheetHeightPt,
    cols,
    rows,
    perSheet: cols * rows,
    cardWPt,
    cardHPt,
    marginPt,
    gapXPt,
    gapYPt,
  };
}

export async function drawCutMarks(
  pdfPage: import('pdf-lib').PDFPage,
  x: number,
  y: number,
  w: number,
  h: number,
): Promise<void> {
  const { rgb } = await import('pdf-lib');
  const len = mmToPt(3);
  const offset = mmToPt(1);
  const color = rgb(0.55, 0.55, 0.55);
  const t = 0.4;
  // bottom-left
  pdfPage.drawLine({ start: { x: x - offset - len, y }, end: { x: x - offset, y }, thickness: t, color });
  pdfPage.drawLine({ start: { x, y: y - offset - len }, end: { x, y: y - offset }, thickness: t, color });
  // bottom-right
  pdfPage.drawLine({ start: { x: x + w + offset, y }, end: { x: x + w + offset + len, y }, thickness: t, color });
  pdfPage.drawLine({ start: { x: x + w, y: y - offset - len }, end: { x: x + w, y: y - offset }, thickness: t, color });
  // top-left
  pdfPage.drawLine({ start: { x: x - offset - len, y: y + h }, end: { x: x - offset, y: y + h }, thickness: t, color });
  pdfPage.drawLine({ start: { x, y: y + h + offset }, end: { x, y: y + h + offset + len }, thickness: t, color });
  // top-right
  pdfPage.drawLine({ start: { x: x + w + offset, y: y + h }, end: { x: x + w + offset + len, y: y + h }, thickness: t, color });
  pdfPage.drawLine({ start: { x: x + w, y: y + h + offset }, end: { x: x + w, y: y + h + offset + len }, thickness: t, color });
}

export { ptToCanonical };
