import type { Unit, PhysicalDimensions, CanonicalDimensions } from '../../types/template';

export const CANONICAL_DPI = 96;
export const MM_PER_INCH = 25.4;
export const PT_PER_INCH = 72;

export function mmToIn(mm: number): number {
  return mm / MM_PER_INCH;
}

export function inToMm(inches: number): number {
  return inches * MM_PER_INCH;
}

export function mmToPt(mm: number): number {
  return (mm / MM_PER_INCH) * PT_PER_INCH;
}

export function ptToMm(pt: number): number {
  return (pt / PT_PER_INCH) * MM_PER_INCH;
}

export function inToPt(inches: number): number {
  return inches * PT_PER_INCH;
}

export function ptToIn(pt: number): number {
  return pt / PT_PER_INCH;
}

export function mmToPx(mm: number, dpi: number = CANONICAL_DPI): number {
  return (mm / MM_PER_INCH) * dpi;
}

export function pxToMm(px: number, dpi: number = CANONICAL_DPI): number {
  return (px / dpi) * MM_PER_INCH;
}

export function inToPx(inches: number, dpi: number = CANONICAL_DPI): number {
  return inches * dpi;
}

export function pxToIn(px: number, dpi: number = CANONICAL_DPI): number {
  return px / dpi;
}

export function ptToPx(pt: number, dpi: number = CANONICAL_DPI): number {
  return (pt / PT_PER_INCH) * dpi;
}

export function pxToPt(px: number, dpi: number = CANONICAL_DPI): number {
  return (px / dpi) * PT_PER_INCH;
}

export function unitToMm(value: number, unit: Unit, dpi: number = 300): number {
  if (unit === 'mm') return value;
  if (unit === 'in') return inToMm(value);
  return pxToMm(value, dpi);
}

export function mmToUnit(mm: number, unit: Unit, dpi: number = 300): number {
  if (unit === 'mm') return mm;
  if (unit === 'in') return mmToIn(mm);
  return mmToPx(mm, dpi);
}

export function roundTo(value: number, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

export function buildDimensions(width: number, height: number, unit: Unit, dpi: number = 300): {
  physical: PhysicalDimensions;
  canonical: CanonicalDimensions;
} {
  const safeDpi = dpi > 0 ? dpi : 300;
  const widthMm = unitToMm(width, unit, safeDpi);
  const heightMm = unitToMm(height, unit, safeDpi);
  return {
    physical: {
      widthMm: roundTo(widthMm, 4),
      heightMm: roundTo(heightMm, 4),
    },
    canonical: {
      width: roundTo(mmToPx(widthMm, CANONICAL_DPI), 4),
      height: roundTo(mmToPx(heightMm, CANONICAL_DPI), 4),
      dpi: CANONICAL_DPI,
    },
  };
}

export function canonicalToExportPx(canonical: number, targetDpi: number): number {
  return (canonical / CANONICAL_DPI) * targetDpi;
}

export function canonicalToPt(canonical: number): number {
  return (canonical / CANONICAL_DPI) * PT_PER_INCH;
}

export function ptToCanonical(pt: number): number {
  return (pt / PT_PER_INCH) * CANONICAL_DPI;
}

export function getExportPixelDimensions(physical: PhysicalDimensions, targetDpi: number): { width: number; height: number } {
  return {
    width: Math.max(1, Math.round(mmToPx(physical.widthMm, targetDpi))),
    height: Math.max(1, Math.round(mmToPx(physical.heightMm, targetDpi))),
  };
}

export function formatDimensions(width: number, height: number, unit: Unit): string {
  const decimals = unit === 'px' ? 0 : unit === 'in' ? 2 : 1;
  return `${roundTo(width, decimals)} × ${roundTo(height, decimals)} ${unit}`;
}

export interface ImageResolutionCheck {
  effectiveDpiX: number;
  effectiveDpiY: number;
  effectiveDpi: number;
  status: 'good' | 'fair' | 'low';
  message: string;
}

export function checkImagePrintResolution(
  imageWidthPx: number,
  imageHeightPx: number,
  physicalWidthMm: number,
  physicalHeightMm: number,
  targetDpi: number = 300,
): ImageResolutionCheck {
  const widthIn = mmToIn(physicalWidthMm);
  const heightIn = mmToIn(physicalHeightMm);
  const effectiveDpiX = widthIn > 0 ? imageWidthPx / widthIn : 0;
  const effectiveDpiY = heightIn > 0 ? imageHeightPx / heightIn : 0;
  const effectiveDpi = Math.round(Math.min(effectiveDpiX, effectiveDpiY));

  if (effectiveDpi >= targetDpi) {
    return {
      effectiveDpiX: Math.round(effectiveDpiX),
      effectiveDpiY: Math.round(effectiveDpiY),
      effectiveDpi,
      status: 'good',
      message: `High resolution (~${effectiveDpi} DPI) — great for printing.`,
    };
  }
  if (effectiveDpi >= 150) {
    return {
      effectiveDpiX: Math.round(effectiveDpiX),
      effectiveDpiY: Math.round(effectiveDpiY),
      effectiveDpi,
      status: 'fair',
      message: `Moderate resolution (~${effectiveDpi} DPI). Prints clearly, though ${targetDpi} DPI is recommended for sharp text.`,
    };
  }
  return {
    effectiveDpiX: Math.round(effectiveDpiX),
    effectiveDpiY: Math.round(effectiveDpiY),
    effectiveDpi,
    status: 'low',
    message: `Low resolution (~${effectiveDpi} DPI) for this physical size. Printed output may appear blurry.`,
  };
}

export function computeImagePlacementRect(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
  mode: 'contain' | 'cover',
): { sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number } {
  if (sourceWidth <= 0 || sourceHeight <= 0 || targetWidth <= 0 || targetHeight <= 0) {
    return { sx: 0, sy: 0, sw: sourceWidth, sh: sourceHeight, dx: 0, dy: 0, dw: targetWidth, dh: targetHeight };
  }
  const srcRatio = sourceWidth / sourceHeight;
  const dstRatio = targetWidth / targetHeight;

  if (mode === 'contain') {
    let dw = targetWidth;
    let dh = targetHeight;
    let dx = 0;
    let dy = 0;
    if (srcRatio > dstRatio) {
      dh = targetWidth / srcRatio;
      dy = (targetHeight - dh) / 2;
    } else {
      dw = targetHeight * srcRatio;
      dx = (targetWidth - dw) / 2;
    }
    return { sx: 0, sy: 0, sw: sourceWidth, sh: sourceHeight, dx, dy, dw, dh };
  }

  // cover
  let sw = sourceWidth;
  let sh = sourceHeight;
  let sx = 0;
  let sy = 0;
  if (srcRatio > dstRatio) {
    sw = sourceHeight * dstRatio;
    sx = (sourceWidth - sw) / 2;
  } else {
    sh = sourceWidth / dstRatio;
    sy = (sourceHeight - sh) / 2;
  }
  return { sx, sy, sw, sh, dx: 0, dy: 0, dw: targetWidth, dh: targetHeight };
}
