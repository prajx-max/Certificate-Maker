import type { TemplateDocument } from '../../types/template';
import { getTemplateDynamicFields } from '../templates/schema';

function escapeCsvCell(value: string): string {
  // Neutralize spreadsheet formula injection on exported CSVs
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function sampleValueForField(fieldKey: string, type: 'text' | 'image' | 'qrcode', index: number): string {
  const padded = String(index + 1).padStart(3, '0');
  if (type === 'image') return `${padded}.jpg`;
  const k = fieldKey.toLowerCase();
  const names = ['Aarav Rao', 'Rahul Kumar', 'Sneha R', 'Maya Patel', 'Daniel Kim'];
  const depts = ['CSE', 'ECE', 'IT', 'Design', 'Physics'];
  const courses = ['Robotics', 'AI Workshop', 'IoT Systems', 'UX Foundations', 'Data Ethics'];
  if (k.includes('name')) return names[index % names.length];
  if (k.includes('id') || k.includes('roll') || k.includes('code')) return padded;
  if (k.includes('dept') || k.includes('department')) return depts[index % depts.length];
  if (k.includes('course') || k.includes('program') || k.includes('workshop')) return courses[index % courses.length];
  if (k.includes('issue') || k.includes('date')) return '2026-12-24';
  if (k.includes('expir') || k.includes('valid')) return '2027-12-24';
  if (k.includes('email')) return `sample${padded}@example.edu`;
  if (k.includes('phone')) return `+91 90000 00${padded}`;
  if (k.includes('role') || k.includes('designation')) return 'Student Member';
  if (k.includes('photo')) return `${padded}.jpg`;
  return `Sample ${index + 1}`;
}

export function buildSampleRowsForTemplate(template: TemplateDocument, count = 5): {
  headers: string[];
  rows: string[][];
} {
  const fields = getTemplateDynamicFields(template);
  const headers =
    fields.length > 0
      ? fields.map((f) => f.fieldKey)
      : ['full_name', 'student_id', 'department', 'course', 'issue_date', 'photo'];

  const fieldTypeByKey = new Map(fields.map((f) => [f.fieldKey, f.type]));
  const rows: string[][] = [];
  for (let i = 0; i < count; i++) {
    rows.push(
      headers.map((h) => sampleValueForField(h, fieldTypeByKey.get(h) ?? 'text', i)),
    );
  }
  return { headers, rows };
}

export function generateSampleCsvBlob(template: TemplateDocument, count = 5): Blob {
  const { headers, rows } = buildSampleRowsForTemplate(template, count);
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
}

export async function generateSampleXlsxBlob(template: TemplateDocument, count = 5): Promise<Blob> {
  const XLSX = await import('xlsx');
  const { headers, rows } = buildSampleRowsForTemplate(template, count);
  const aoa = [headers, ...rows];
  const sheet = XLSX.utils.aoa_to_sheet(aoa);
  // Store all sample values as explicit strings so leading zeros ("001") survive Excel reopening
  const ref = sheet['!ref'];
  if (ref) {
    const range = XLSX.utils.decode_range(ref);
    for (let r = range.s.r; r <= range.e.r; r++) {
      for (let c = range.s.c; c <= range.e.c; c++) {
        const addr = XLSX.utils.encode_cell({ r, c });
        if (sheet[addr]) {
          sheet[addr].t = 's';
          sheet[addr].z = '@';
        }
      }
    }
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, 'Recipients');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
