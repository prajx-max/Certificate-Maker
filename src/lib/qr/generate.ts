import type { TemplateElement } from '../../types/template';

export function resolveQrContent(element: TemplateElement, values: Record<string, string>): string {
  if (element.mode === 'static' || element.qrMode === 'text' || element.qrMode === 'url') {
    return (element.staticValue ?? element.qrTemplate ?? element.sampleValue ?? '').trim();
  }
  if (element.qrMode === 'template') {
    const tpl = element.qrTemplate ?? '';
    return tpl
      .replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_m, key: string) => {
        return values[key] ?? values[key.toLowerCase()] ?? '';
      })
      .trim();
  }
  const key = element.fieldKey ?? '';
  if (!key) return '';
  const direct = values[key];
  if (direct !== undefined && direct !== '') return direct.trim();
  const foundEntry = Object.entries(values).find(([k]) => k.toLowerCase() === key.toLowerCase());
  return (foundEntry?.[1] ?? element.defaultValue ?? '').trim();
}

function parseHexColor(color: string): [number, number, number] | null {
  const hex = color.trim().replace('#', '');
  if (/^[0-9a-f]{3}$/i.test(hex)) {
    return [
      parseInt(hex[0] + hex[0], 16),
      parseInt(hex[1] + hex[1], 16),
      parseInt(hex[2] + hex[2], 16),
    ];
  }
  if (/^[0-9a-f]{6}$/i.test(hex)) {
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ];
  }
  return null;
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function getContrastRatio(fg: string, bg: string): number | null {
  const rgbFg = parseHexColor(fg);
  const rgbBg = parseHexColor(bg);
  if (!rgbFg || !rgbBg) return null;
  const l1 = relativeLuminance(rgbFg);
  const l2 = relativeLuminance(rgbBg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function inspectQrWarnings(element: TemplateElement, content: string): Array<{
  code: 'qr_contrast' | 'qr_quiet_zone' | 'qr_empty';
  message: string;
}> {
  const warnings: Array<{ code: 'qr_contrast' | 'qr_quiet_zone' | 'qr_empty'; message: string }> = [];
  if (!content) {
    warnings.push({ code: 'qr_empty', message: `QR field "${element.name}" has empty content.` });
  }
  const fg = element.style.qrForeground ?? '#000000';
  const bg = element.style.qrBackground ?? '#ffffff';
  const ratio = getContrastRatio(fg, bg);
  if (ratio !== null && ratio < 4) {
    warnings.push({
      code: 'qr_contrast',
      message: `QR "${element.name}" has low contrast (${ratio.toFixed(1)}:1). Scanners may fail; use dark modules on a light background.`,
    });
  }
  const margin = element.style.qrMargin ?? 2;
  if (margin < 2) {
    warnings.push({
      code: 'qr_quiet_zone',
      message: `QR "${element.name}" quiet zone (${margin}) is below recommended (≥ 2 modules).`,
    });
  }
  return warnings;
}

export async function renderQrToCanvas(
  text: string,
  sizePx: number,
  options?: {
    foreground?: string;
    background?: string;
    margin?: number;
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
  },
): Promise<HTMLCanvasElement> {
  const QRCode = await import('qrcode');
  const canvas = document.createElement('canvas');
  const clampedSize = Math.max(64, Math.min(2048, Math.round(sizePx)));
  canvas.width = clampedSize;
  canvas.height = clampedSize;
  await QRCode.toCanvas(canvas, text || ' ', {
    width: clampedSize,
    margin: options?.margin ?? 2,
    errorCorrectionLevel: options?.errorCorrectionLevel ?? 'M',
    color: {
      dark: options?.foreground ?? '#0f172a',
      light: options?.background ?? '#ffffff',
    },
  });
  return canvas;
}

export async function renderQrToOffscreenCanvas(
  text: string,
  sizePx: number,
  options?: {
    foreground?: string;
    background?: string;
    margin?: number;
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
  },
): Promise<OffscreenCanvas> {
  const QRCode = await import('qrcode');
  const clampedSize = Math.max(64, Math.min(2048, Math.round(sizePx)));
  const qr = QRCode.create(text || ' ', {
    errorCorrectionLevel: options?.errorCorrectionLevel ?? 'M',
  });
  const modules = qr.modules;
  const count = modules.size;
  const margin = Math.max(0, options?.margin ?? 2);
  const totalModules = count + margin * 2;
  const scale = clampedSize / totalModules;

  const canvas = new OffscreenCanvas(clampedSize, clampedSize);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not acquire 2D context for QR OffscreenCanvas');

  ctx.fillStyle = options?.background ?? '#ffffff';
  ctx.fillRect(0, 0, clampedSize, clampedSize);

  ctx.fillStyle = options?.foreground ?? '#0f172a';
  const moduleSize = Math.ceil(scale);
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (modules.get(row, col)) {
        const x = Math.floor((col + margin) * scale);
        const y = Math.floor((row + margin) * scale);
        ctx.fillRect(x, y, moduleSize, moduleSize);
      }
    }
  }
  return canvas;
}
