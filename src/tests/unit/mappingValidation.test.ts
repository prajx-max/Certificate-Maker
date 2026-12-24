import { describe, expect, it } from 'vitest';
import { formatDateValue, mapRecordValues, suggestColumnForField } from '../../lib/spreadsheet/mapping';
import { validateRecords } from '../../lib/spreadsheet/validation';
import type { FieldMapping, SpreadsheetRecord } from '../../types/spreadsheet';

describe('Field mapping, date formatting, and validation', () => {
  it('auto-suggests columns using exact, synonym, and partial matches', () => {
    const headers = ['Student Name', 'Roll_No', 'Dept', 'Date of Issue', 'Photo_File'];
    expect(suggestColumnForField('full_name', headers)).toBe('Student Name');
    expect(suggestColumnForField('student_id', headers)).toBe('Roll_No');
    expect(suggestColumnForField('department', headers)).toBe('Dept');
    expect(suggestColumnForField('issue_date', headers)).toBe('Date of Issue');
    expect(suggestColumnForField('photo', headers)).toBe('Photo_File');
  });

  it('formats dates safely and leaves invalid strings untouched', () => {
    expect(formatDateValue('2026-12-24', 'DD MMM YYYY')).toBe('24 Dec 2026');
    expect(formatDateValue('2026-12-24', 'DD/MM/YYYY')).toBe('24/12/2026');
    expect(formatDateValue('2026-12-24', 'MM/DD/YYYY')).toBe('12/24/2026');
    expect(formatDateValue('2026-12-24', 'MMMM D, YYYY')).toBe('December 24, 2026');
    expect(formatDateValue('Not a date', 'DD MMM YYYY')).toBe('Not a date');
  });

  it('maps fields and preserves raw columns for templates', () => {
    const mappings: FieldMapping[] = [
      { elementId: 'e1', fieldKey: 'full_name', elementName: 'Name', elementType: 'text', column: 'Name', required: true, dateFormat: 'original' },
      { elementId: 'e2', fieldKey: 'issue_date', elementName: 'Date', elementType: 'text', column: 'Issued', required: true, dateFormat: 'DD MMM YYYY' },
    ];
    const out = mapRecordValues({ Name: 'Aarav Rao', Issued: '2026-12-24', Extra: '001' }, mappings);
    expect(out.full_name).toBe('Aarav Rao');
    expect(out.issue_date).toBe('24 Dec 2026');
    expect(out.Extra).toBe('001');
  });

  it('detects missing required fields and duplicate IDs while respecting excluded rows', () => {
    const mappings: FieldMapping[] = [
      { elementId: 'e1', fieldKey: 'full_name', elementName: 'Full Name', elementType: 'text', column: 'full_name', required: true, dateFormat: 'original' },
      { elementId: 'e2', fieldKey: 'student_id', elementName: 'Student ID', elementType: 'text', column: 'student_id', required: true, dateFormat: 'original' },
    ];
    const records: SpreadsheetRecord[] = [
      { id: 'r1', rowIndex: 2, excluded: false, values: { full_name: 'Aarav', student_id: '001' } },
      { id: 'r2', rowIndex: 3, excluded: false, values: { full_name: '', student_id: '001' } },
      { id: 'r3', rowIndex: 4, excluded: true, values: { full_name: '', student_id: '' } },
    ];
    const issues = validateRecords(records, mappings);
    expect(issues.filter((i) => i.code === 'missing_required')).toHaveLength(1);
    expect(issues.filter((i) => i.code === 'duplicate_id')).toHaveLength(2);
  });
});
