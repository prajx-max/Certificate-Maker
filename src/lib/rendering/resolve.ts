import type { BackgroundPlacement, TemplateElement, TemplatePage } from '../../types/template';
import type { RenderWarning } from '../../types/generation';
import { formatDateValue } from '../spreadsheet/mapping';
import { inspectQrWarnings, resolveQrContent } from '../qr/generate';
import { computeImagePlacementRect } from '../units/convert';

export interface BackgroundDrawRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export function computeBackgroundPlacementRect(
  sourceWidth: number,
  sourceHeight: number,
  canvasWidth: number,
  canvasHeight: number,
  placement: BackgroundPlacement,
): BackgroundDrawRect {
  if (placement.fit === 'manual') {
    const scale = placement.scale > 0 ? placement.scale : 1;
    return {
      sx: 0,
      sy: 0,
      sw: sourceWidth,
      sh: sourceHeight,
      dx: placement.x,
      dy: placement.y,
      dw: sourceWidth * scale,
      dh: sourceHeight * scale,
    };
  }
  return computeImagePlacementRect(
    sourceWidth,
    sourceHeight,
    canvasWidth,
    canvasHeight,
    placement.fit === 'fill' ? 'cover' : 'contain',
  );
}

export function resolveElementText(
  element: TemplateElement,
  values: Record<string, string>,
  mode: 'editor' | 'preview' | 'export',
): string {
  if (element.mode === 'static') {
    return element.staticValue ?? '';
  }
  const key = element.fieldKey ?? '';
  let raw: string | undefined;
  if (key) {
    raw = values[key];
    if (raw === undefined) {
      const lower = key.toLowerCase();
      const found = Object.entries(values).find(([k]) => k.toLowerCase() === lower);
      if (found) raw = found[1];
    }
  }

  if (mode === 'editor') {
    if (raw !== undefined && raw !== '') return raw;
    return element.sampleValue || element.defaultValue || `{{${key || 'field'}}}`;
  }

  const finalRaw = raw !== undefined && raw.trim() !== '' ? raw : (element.defaultValue ?? '');
  if (element.dateFormat && element.dateFormat !== 'original' && finalRaw) {
    return formatDateValue(finalRaw, element.dateFormat);
  }
  return finalRaw;
}

export function resolveElementQr(
  element: TemplateElement,
  values: Record<string, string>,
  mode: 'editor' | 'preview' | 'export',
): { content: string; warnings: RenderWarning[] } {
  let content = resolveQrContent(element, values);
  if (!content && mode === 'editor') {
    content = element.sampleValue || element.qrTemplate || 'SAMPLE-001';
  }
  const rawWarnings = inspectQrWarnings(element, content);
  const warnings: RenderWarning[] = rawWarnings.map((w) => ({
    elementId: element.id,
    fieldKey: element.fieldKey,
    pageIndex: 0,
    code: w.code,
    message: w.message,
  }));
  return { content, warnings };
}

export function getSortedVisibleElements(page: TemplatePage): TemplateElement[] {
  return [...page.elements]
    .filter((e) => e.visible)
    .sort((a, b) => a.zIndex - b.zIndex);
}

/**
 * Checks whether a string fits inside WinAnsi encoding supported by pdf-lib standard fonts.
 */
export function isWinAnsiSupported(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0x0a || code === 0x0d || code === 0x09) continue;
    if (code >= 0x20 && code <= 0x7e) continue;
    if (code >= 0xa0 && code <= 0xff) continue;
    // Common Windows-1252 punctuation/currency symbols
    if (
      code === 0x2013 || code === 0x2014 || code === 0x2018 || code === 0x2019 ||
      code === 0x201c || code === 0x201d || code === 0x2022 || code === 0x2026 ||
      code === 0x20ac || code === 0x2122
    ) {
      continue;
    }
    return false;
  }
  return true;
}

export function hexToRgbNormalized(hex: string, fallback: [number, number, number] = [0, 0, 0]): [number, number, number] {
  const cleaned = (hex || '').trim().replace('#', '');
  if (/^[0-9a-f]{3}$/i.test(cleaned)) {
    return [
      parseInt(cleaned[0] + cleaned[0], 16) / 255,
      parseInt(cleaned[1] + cleaned[1], 16) / 255,
      parseInt(cleaned[2] + cleaned[2], 16) / 255,
    ];
  }
  if (/^[0-9a-f]{6}$/i.test(cleaned)) {
    return [
      parseInt(cleaned.slice(0, 2), 16) / 255,
      parseInt(cleaned.slice(2, 4), 16) / 255,
      parseInt(cleaned.slice(4, 6), 16) / 255,
    ];
  }
  return fallback;
}
