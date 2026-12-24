import type { DateFormat, TemplateDocument } from '../../types/template';
import type { FieldMapping } from '../../types/spreadsheet';
import { getTemplateDynamicFields } from '../templates/schema';

const SYNONYMS: Record<string, string[]> = {
  full_name: ['name', 'fullname', 'student_name', 'employee_name', 'recipient', 'recipient_name', 'participant', 'member_name'],
  student_id: ['id', 'studentid', 'roll', 'roll_no', 'roll_number', 'reg_no', 'registration_no', 'reg_id', 'code'],
  employee_id: ['emp_id', 'employeeid', 'staff_id', 'id', 'badge_id', 'emp_no'],
  department: ['dept', 'branch', 'division', 'team', 'faculty', 'stream'],
  course: ['program', 'programme', 'workshop', 'event', 'title', 'certification', 'subject', 'track'],
  issue_date: ['date', 'issued', 'issued_on', 'date_of_issue', 'issued_date', 'award_date'],
  expiry_date: ['valid_until', 'valid_thru', 'expires', 'expiry', 'expiration', 'validity'],
  photo: ['image', 'picture', 'avatar', 'headshot', 'portrait', 'photo_file', 'photo_filename'],
  signature: ['sign', 'sig', 'authorized_signature'],
  qr_content: ['qr', 'qrcode', 'qr_data', 'qr_value', 'code', 'url', 'link'],
  email: ['mail', 'e_mail', 'email_address'],
  phone: ['mobile', 'tel', 'telephone', 'contact', 'phone_number'],
  role: ['designation', 'position', 'title', 'job_title'],
};

function normalizeToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function suggestColumnForField(fieldKey: string, headers: string[]): string {
  if (headers.length === 0) return '';
  const target = normalizeToken(fieldKey);
  if (!target) return '';

  // 1. Exact case-insensitive match
  for (const h of headers) {
    if (normalizeToken(h) === target) return h;
  }

  // 2. Synonym exact match
  const aliasList = SYNONYMS[target] ?? [];
  for (const alias of aliasList) {
    const found = headers.find((h) => normalizeToken(h) === alias);
    if (found) return found;
  }

  // 3. Partial containment match
  for (const h of headers) {
    const nh = normalizeToken(h);
    if (nh && (nh.includes(target) || target.includes(nh))) return h;
  }

  return '';
}

export function buildAutoMappings(template: TemplateDocument, headers: string[]): FieldMapping[] {
  const fields = getTemplateDynamicFields(template);
  return fields.map((f) => ({
    elementId: f.elementId,
    fieldKey: f.fieldKey,
    elementName: f.name,
    elementType: f.type,
    column: suggestColumnForField(f.fieldKey, headers) || suggestColumnForField(f.name, headers),
    required: f.required,
    dateFormat: f.dateFormat ?? 'original',
  }));
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function parseDateValue(raw: string): Date | null {
  const s = raw.trim();
  if (!s) return null;
  // ISO YYYY-MM-DD
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]) - 1;
    const d = Number(iso[3]);
    const date = new Date(Date.UTC(y, m, d));
    if (date.getUTCFullYear() === y && date.getUTCMonth() === m && date.getUTCDate() === d) {
      return date;
    }
    return null;
  }
  // Slash/dash DD/MM/YYYY or MM/DD/YYYY (assume DD/MM if first > 12)
  const slash = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (slash) {
    const a = Number(slash[1]);
    const b = Number(slash[2]);
    const y = Number(slash[3]);
    const day = a > 12 ? a : b > 12 ? b : b;
    const month = a > 12 ? b - 1 : b > 12 ? a - 1 : a - 1;
    const date = new Date(Date.UTC(y, month, day));
    if (!Number.isNaN(date.getTime())) return date;
  }
  // Fallback Excel serial date (strictly numeric between 25000 and 70000)
  if (/^\d{5}$/.test(s)) {
    const serial = Number(s);
    if (serial >= 25000 && serial <= 70000) {
      const utcMs = (serial - 25569) * 86400 * 1000;
      const date = new Date(utcMs);
      if (!Number.isNaN(date.getTime())) return date;
    }
  }
  return null;
}

export function formatDateValue(raw: string, format: DateFormat): string {
  if (!raw || format === 'original') return raw;
  const date = parseDateValue(raw);
  if (!date) return raw; // Leave untouched if not a recognizable date
  const yyyy = String(date.getUTCFullYear());
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mShort = MONTH_SHORT[date.getUTCMonth()];
  const mLong = MONTH_LONG[date.getUTCMonth()];
  const dNum = String(date.getUTCDate());

  switch (format) {
    case 'YYYY-MM-DD':
      return `${yyyy}-${mm}-${dd}`;
    case 'DD/MM/YYYY':
      return `${dd}/${mm}/${yyyy}`;
    case 'MM/DD/YYYY':
      return `${mm}/${dd}/${yyyy}`;
    case 'DD MMM YYYY':
      return `${dd} ${mShort} ${yyyy}`;
    case 'MMMM D, YYYY':
      return `${mLong} ${dNum}, ${yyyy}`;
    default:
      return raw;
  }
}

export function mapRecordValues(
  recordValues: Record<string, string>,
  mappings: FieldMapping[],
  globalDateFormat: DateFormat = 'original',
): Record<string, string> {
  const mapped: Record<string, string> = {};
  // Include all original columns (lowercase and original) for filename patterns / QR templates
  for (const [col, val] of Object.entries(recordValues)) {
    mapped[col] = val;
    mapped[col.toLowerCase()] = val;
  }
  for (const m of mappings) {
    if (!m.column) continue;
    let value = recordValues[m.column] ?? '';
    const effectiveFormat = m.dateFormat && m.dateFormat !== 'original' ? m.dateFormat : globalDateFormat;
    if (effectiveFormat !== 'original' && value && /date|valid|expir|issue/i.test(m.fieldKey)) {
      value = formatDateValue(value, effectiveFormat);
    }
    mapped[m.fieldKey] = value;
  }
  return mapped;
}
