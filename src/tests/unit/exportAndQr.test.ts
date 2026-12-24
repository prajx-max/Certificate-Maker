import { describe, expect, it } from 'vitest';
import { buildFilename, sanitizeFilenameSegment, UniqueFilenameAllocator } from '../../lib/export/filename';
import { getContrastRatio, inspectQrWarnings, resolveQrContent } from '../../lib/qr/generate';
import { PDFDocument } from 'pdf-lib';
import { computePrintSheetGrid } from '../../lib/export/pdfExport';
import { mmToPt } from '../../lib/units/convert';
import { createElement } from '../../lib/templates/defaults';

describe('Filenames, QR content, and print-sheet dimensions', () => {
  it('sanitizes filenames safely including reserved Windows names', () => {
    expect(sanitizeFilenameSegment('Aarav/Rao:001*?"<>|')).toBe('Aarav_Rao_001');
    expect(sanitizeFilenameSegment('CON')).toBe('_CON');
    expect(
      buildFilename('{full_name}_{student_id}.pdf', { full_name: 'Aarav Rao', student_id: '001' }, 1, 'pdf'),
    ).toBe('Aarav_Rao_001.pdf');
    expect(
      buildFilename('{full_name}_ID', { full_name: 'Rahul Kumar' }, 2, 'png', 'Front'),
    ).toBe('Rahul_Kumar_ID_Front.png');
  });

  it('deduplicates colliding filenames deterministically', () => {
    const alloc = new UniqueFilenameAllocator();
    expect(alloc.allocate('Aarav_001.pdf')).toBe('Aarav_001.pdf');
    expect(alloc.allocate('aarav_001.pdf')).toBe('aarav_001_2.pdf');
    expect(alloc.allocate('Aarav_001.pdf')).toBe('Aarav_001_3.pdf');
  });

  it('resolves QR content for field, template, and static modes and warns on poor contrast/quiet zone', () => {
    const el = createElement('qrcode', 'dynamic', 500, 400, 1);
    el.qrMode = 'template';
    el.qrTemplate = 'PASS:{{student_id}}|{{full_name}}';
    expect(resolveQrContent(el, { student_id: '001', full_name: 'Aarav Rao' })).toBe('PASS:001|Aarav Rao');

    el.style.qrForeground = '#cccccc';
    el.style.qrBackground = '#ffffff';
    el.style.qrMargin = 0;
    const ratio = getContrastRatio('#cccccc', '#ffffff');
    expect(ratio).not.toBeNull();
    expect(ratio!).toBeLessThan(4);

    const warnings = inspectQrWarnings(el, 'PASS:001');
    expect(warnings.some((w) => w.code === 'qr_contrast')).toBe(true);
    expect(warnings.some((w) => w.code === 'qr_quiet_zone')).toBe(true);
  });

  it('calculates exact physical A4 print-sheet grid without silently scaling cards', () => {
    const grid = computePrintSheetGrid(
      { widthMm: 85.6, heightMm: 53.98 },
      {
        enabled: true,
        pagePreset: 'a4_portrait',
        marginMm: 10,
        gapXMmm: 4,
        gapYMmm: 4,
        cutMarks: true,
        frontBackMode: 'duplex_sheets',
      },
    );
    expect(grid.sheetWidthPt).toBeCloseTo(mmToPt(210), 2);
    expect(grid.sheetHeightPt).toBeCloseTo(mmToPt(297), 2);
    expect(grid.cardWPt).toBeCloseTo(mmToPt(85.6), 2);
    expect(grid.cardHPt).toBeCloseTo(mmToPt(53.98), 2);
    expect(grid.cols).toBe(2);
    expect(grid.rows).toBe(4);
    expect(grid.perSheet).toBe(8);

    // Oversized document returns 0 per sheet instead of shrinking silently
    const impossible = computePrintSheetGrid(
      { widthMm: 297, heightMm: 210 },
      {
        enabled: true,
        pagePreset: 'a4_portrait',
        marginMm: 10,
        gapXMmm: 4,
        gapYMmm: 4,
        cutMarks: false,
        frontBackMode: 'front_only',
      },
    );
    expect(impossible.perSheet).toBe(0);
  });

  it('produces exact physical page dimensions in generated pdf-lib documents', async () => {
    const doc = await PDFDocument.create();
    const wPt = mmToPt(85.6);
    const hPt = mmToPt(53.98);
    doc.addPage([wPt, hPt]);
    const bytes = await doc.save();
    const reloaded = await PDFDocument.load(bytes);
    const size = reloaded.getPage(0).getSize();
    expect(size.width).toBeCloseTo(242.6457, 2);
    expect(size.height).toBeCloseTo(153.0142, 2);
  });
});
