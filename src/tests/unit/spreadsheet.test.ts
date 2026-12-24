import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  buildRecordsFromRows,
  detectHeaderRowIndex,
  parseCsvToRows,
} from '../../lib/spreadsheet/parse';

describe('Spreadsheet parsing and leading-zero preservation', () => {
  it('preserves leading zeros, quoted commas, BOM, and Unicode in CSV', () => {
    const csv =
      '\ufefffull_name,student_id,department,course,issue_date\r\n' +
      '"Rao, Aarav",001,CSE,"Robotics, AI & IoT",2026-12-24\r\n' +
      'José Núñez,002,ECE,தமிழ் / हिन्दी Workshop,2026-12-24\r\n' +
      'Sneha R,003,IT,IoT,2026-12-24\r\n';
    const rows = parseCsvToRows(csv);
    expect(rows).toHaveLength(4);
    const { headers, records } = buildRecordsFromRows(rows, 0);
    expect(headers).toEqual(['full_name', 'student_id', 'department', 'course', 'issue_date']);
    expect(records[0].values.student_id).toBe('001');
    expect(records[0].values.full_name).toBe('Rao, Aarav');
    expect(records[0].values.course).toBe('Robotics, AI & IoT');
    expect(records[1].values.student_id).toBe('002');
    expect(records[1].values.full_name).toBe('José Núñez');
    expect(records[1].values.course).toBe('தமிழ் / हिन्दी Workshop');
    expect(records[2].values.student_id).toBe('003');
  });

  it('detects the header row after a title banner row', () => {
    const rows = [
      ['Annual Event Sheet', '', '', ''],
      ['', '', '', ''],
      ['full_name', 'student_id', 'department', 'course'],
      ['Aarav Rao', '001', 'CSE', 'Robotics'],
    ];
    expect(detectHeaderRowIndex(rows)).toBe(2);
  });

  it('writes and reads Excel XLSX preserving formatted leading zeros without executing formulas', () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['full_name', 'student_id'],
      ['Aarav Rao', '001'],
      ['Rahul Kumar', '002'],
    ]);
    ws['B2'].t = 's';
    ws['B2'].z = '@';
    ws['B3'].t = 'n';
    ws['B3'].v = 2;
    ws['B3'].z = '000';
    ws['B3'].w = '002';

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const reread = XLSX.read(buf, { type: 'array', cellFormula: false, bookVBA: false });
    const sheet = reread.Sheets['Sheet1'];
    expect(sheet['B2'].v).toBe('001');
    expect(sheet['B3'].w || String(sheet['B3'].v)).toBe('002');
  });
});
