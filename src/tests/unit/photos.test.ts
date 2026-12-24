import { describe, expect, it } from 'vitest';
import { matchPhotosToRecords, stripExtension } from '../../lib/photos/match';
import type { PhotoAsset, SpreadsheetRecord } from '../../types/spreadsheet';

function makePhoto(id: string, fileName: string): PhotoAsset {
  return {
    id,
    fileName,
    baseName: stripExtension(fileName),
    mimeType: 'image/jpeg',
    size: 100,
    blob: new Blob(['fake'], { type: 'image/jpeg' }),
  };
}

describe('Photo matching', () => {
  const records: SpreadsheetRecord[] = [
    { id: 'r1', rowIndex: 2, excluded: false, values: { student_id: '001', photo: '001.jpg' } },
    { id: 'r2', rowIndex: 3, excluded: false, values: { student_id: '002', photo: '002.png' } },
    { id: 'r3', rowIndex: 4, excluded: false, values: { student_id: '003', photo: '003.jpg' } },
  ];

  it('matches by filename without extension against student ID, tracks missing & unmatched', () => {
    const photos = [
      makePhoto('p1', '001.jpg'),
      makePhoto('p2', '002.JPG'),
      makePhoto('p9', '999.jpg'),
    ];
    const state = matchPhotosToRecords(records, photos, {
      strategy: 'id_column',
      matchColumn: 'student_id',
    });
    expect(state.assignments.r1).toBe('p1');
    expect(state.assignments.r2).toBe('p2');
    expect(state.missingPhotoRowIds).toEqual(['r3']);
    expect(state.unmatchedPhotoIds).toEqual(['p9']);
  });

  it('detects duplicate photo base filenames and applies manual override', () => {
    const photos = [
      makePhoto('p1', '001.jpg'),
      makePhoto('p1b', '001.png'),
      makePhoto('p3', 'custom_003.jpg'),
    ];
    const state = matchPhotosToRecords(records, photos, {
      strategy: 'id_column',
      matchColumn: 'student_id',
      manualOverrides: { r3: 'p3' },
    });
    expect(state.duplicateFileNames).toEqual(['001']);
    expect(state.assignments.r3).toBe('p3');
    expect(state.missingPhotoRowIds).toEqual(['r2']);
  });
});
