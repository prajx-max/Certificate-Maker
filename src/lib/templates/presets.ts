import type { DocumentType, Orientation, Unit } from '../../types/template';

export interface DocumentTypeInfo {
  id: DocumentType;
  label: string;
  description: string;
  defaultPresetId: string;
  supportsDoubleSided: boolean;
}

export const DOCUMENT_TYPES: DocumentTypeInfo[] = [
  {
    id: 'student_id',
    label: 'Student ID Card',
    description: 'Two-sided CR80 card with photo, ID number, and QR code.',
    defaultPresetId: 'id_landscape',
    supportsDoubleSided: true,
  },
  {
    id: 'employee_id',
    label: 'Employee ID Card',
    description: 'Staff badge with department, role, photo, and expiry date.',
    defaultPresetId: 'id_portrait',
    supportsDoubleSided: true,
  },
  {
    id: 'certificate',
    label: 'Certificate',
    description: 'Award, course completion, or participation certificates.',
    defaultPresetId: 'a4_landscape',
    supportsDoubleSided: false,
  },
  {
    id: 'event_badge',
    label: 'Event Badge',
    description: 'Conference or workshop attendee pass with QR code.',
    defaultPresetId: 'id_portrait',
    supportsDoubleSided: true,
  },
  {
    id: 'membership_card',
    label: 'Membership Card',
    description: 'Club, library, or gym card with member ID and validity.',
    defaultPresetId: 'id_landscape',
    supportsDoubleSided: true,
  },
  {
    id: 'custom',
    label: 'Custom Document',
    description: 'Any ticket, label, voucher, slip, or printable card.',
    defaultPresetId: 'a4_portrait',
    supportsDoubleSided: false,
  },
];

export interface DimensionPreset {
  id: string;
  label: string;
  width: number;
  height: number;
  unit: Unit;
  orientation: Orientation;
  note: string;
}

export const DIMENSION_PRESETS: DimensionPreset[] = [
  {
    id: 'id_landscape',
    label: 'Standard ID Card (Landscape)',
    width: 85.6,
    height: 53.98,
    unit: 'mm',
    orientation: 'landscape',
    note: 'CR80 • 85.60 × 53.98 mm',
  },
  {
    id: 'id_portrait',
    label: 'Portrait ID Card',
    width: 53.98,
    height: 85.6,
    unit: 'mm',
    orientation: 'portrait',
    note: 'CR80 • 53.98 × 85.60 mm',
  },
  {
    id: 'a4_portrait',
    label: 'A4 Portrait',
    width: 210,
    height: 297,
    unit: 'mm',
    orientation: 'portrait',
    note: '210 × 297 mm',
  },
  {
    id: 'a4_landscape',
    label: 'A4 Landscape',
    width: 297,
    height: 210,
    unit: 'mm',
    orientation: 'landscape',
    note: '297 × 210 mm',
  },
  {
    id: 'us_letter',
    label: 'US Letter (Portrait)',
    width: 8.5,
    height: 11,
    unit: 'in',
    orientation: 'portrait',
    note: '8.5 × 11 in',
  },
  {
    id: 'us_letter_landscape',
    label: 'US Letter (Landscape)',
    width: 11,
    height: 8.5,
    unit: 'in',
    orientation: 'landscape',
    note: '11 × 8.5 in',
  },
];

export const PRINT_SHEET_PRESETS = {
  a4_portrait: { label: 'A4 Portrait (210 × 297 mm)', widthMm: 210, heightMm: 297 },
  a4_landscape: { label: 'A4 Landscape (297 × 210 mm)', widthMm: 297, heightMm: 210 },
  letter_portrait: { label: 'US Letter Portrait (8.5 × 11 in)', widthMm: 215.9, heightMm: 279.4 },
  letter_landscape: { label: 'US Letter Landscape (11 × 8.5 in)', widthMm: 279.4, heightMm: 215.9 },
} as const;

export const AVAILABLE_FONTS = [
  { id: 'Inter Variable', label: 'Inter (Sans — Bundled)', pdfStandard: 'helvetica' as const },
  { id: 'Merriweather', label: 'Merriweather (Serif — Bundled)', pdfStandard: 'times' as const },
  { id: 'Helvetica, Arial, sans-serif', label: 'Helvetica / Arial (System Sans)', pdfStandard: 'helvetica' as const },
  { id: 'Georgia, "Times New Roman", serif', label: 'Georgia / Times (System Serif)', pdfStandard: 'times' as const },
  { id: '"Courier New", ui-monospace, monospace', label: 'Courier / Mono (System Mono)', pdfStandard: 'courier' as const },
];
