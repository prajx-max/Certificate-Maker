import { describe, expect, it } from 'vitest';
import {
  buildDimensions,
  CANONICAL_DPI,
  canonicalToExportPx,
  canonicalToPt,
  checkImagePrintResolution,
  computeImagePlacementRect,
  getExportPixelDimensions,
  inToMm,
  mmToIn,
  mmToPt,
  mmToPx,
  ptToCanonical,
  ptToMm,
  pxToMm,
} from '../../lib/units/convert';

describe('Coordinate & unit conversions', () => {
  it('converts mm, inches, points, and pixels round-trip accurately', () => {
    expect(mmToIn(25.4)).toBeCloseTo(1, 6);
    expect(inToMm(1)).toBeCloseTo(25.4, 6);
    expect(mmToPt(25.4)).toBeCloseTo(72, 6);
    expect(ptToMm(72)).toBeCloseTo(25.4, 6);
    expect(mmToPx(25.4, 300)).toBeCloseTo(300, 6);
    expect(pxToMm(300, 300)).toBeCloseTo(25.4, 6);
  });

  it('maps CR80 ID card dimensions accurately across canonical and export spaces', () => {
    const { physical, canonical } = buildDimensions(85.6, 53.98, 'mm', 300);
    expect(physical.widthMm).toBeCloseTo(85.6, 3);
    expect(physical.heightMm).toBeCloseTo(53.98, 3);
    expect(canonical.dpi).toBe(CANONICAL_DPI);
    expect(canonicalToPt(canonical.width)).toBeCloseTo(mmToPt(85.6), 2);
    expect(canonicalToExportPx(canonical.width, 300)).toBeCloseTo(1011.02, 1);

    const exportPx = getExportPixelDimensions(physical, 300);
    expect(exportPx.width).toBe(1011);
    expect(exportPx.height).toBe(638);
  });

  it('converts typographic pt cleanly to canonical px and back', () => {
    expect(ptToCanonical(12)).toBeCloseTo(16, 4);
    expect(canonicalToPt(16)).toBeCloseTo(12, 4);
  });

  it('computes contain and cover placements preserving aspect ratio', () => {
    const contain = computeImagePlacementRect(2000, 1000, 400, 400, 'contain');
    expect(contain.dw).toBeCloseTo(400);
    expect(contain.dh).toBeCloseTo(200);
    expect(contain.dy).toBeCloseTo(100);

    const cover = computeImagePlacementRect(2000, 1000, 400, 400, 'cover');
    expect(cover.dw).toBeCloseTo(400);
    expect(cover.dh).toBeCloseTo(400);
    expect(cover.sw).toBeCloseTo(1000);
    expect(cover.sx).toBeCloseTo(500);
  });

  it('flags low print DPI images', () => {
    const low = checkImagePrintResolution(600, 400, 297, 210, 300);
    expect(low.status).toBe('low');
    const good = checkImagePrintResolution(3508, 2480, 297, 210, 300);
    expect(good.status).toBe('good');
  });
});
