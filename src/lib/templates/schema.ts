import { z } from 'zod';
import { TEMPLATE_SCHEMA_VERSION, type TemplateDocument } from '../../types/template';

export const unitSchema = z.enum(['mm', 'in', 'px']);
export const orientationSchema = z.enum(['landscape', 'portrait']);
export const documentTypeSchema = z.enum([
  'student_id',
  'employee_id',
  'certificate',
  'event_badge',
  'membership_card',
  'custom',
]);
export const backgroundFitSchema = z.enum(['fit', 'fill', 'manual']);
export const elementTypeSchema = z.enum(['text', 'image', 'qrcode', 'shape']);
export const dateFormatSchema = z.enum([
  'original',
  'YYYY-MM-DD',
  'DD/MM/YYYY',
  'MM/DD/YYYY',
  'DD MMM YYYY',
  'MMMM D, YYYY',
]);

export const elementStyleSchema = z.object({
  fontFamily: z.string().max(120).optional(),
  fontSizePt: z.number().min(2).max(400).optional(),
  fontWeight: z.enum(['400', '500', '600', '700', '800']).optional(),
  fontStyle: z.enum(['normal', 'italic']).optional(),
  color: z.string().max(40).optional(),
  textAlign: z.enum(['left', 'center', 'right']).optional(),
  verticalAlign: z.enum(['top', 'middle', 'bottom']).optional(),
  lineHeight: z.number().min(0.6).max(4).optional(),
  letterSpacing: z.number().min(-10).max(40).optional(),
  wordWrap: z.boolean().optional(),
  overflow: z.enum(['shrink', 'wrap', 'truncate', 'warn']).optional(),
  fill: z.string().max(40).optional(),
  opacity: z.number().min(0).max(1).optional(),
  stroke: z.string().max(40).optional(),
  strokeWidth: z.number().min(0).max(100).optional(),
  cornerRadius: z.number().min(0).max(500).optional(),
  imageFit: z.enum(['contain', 'cover']).optional(),
  qrForeground: z.string().max(40).optional(),
  qrBackground: z.string().max(40).optional(),
  qrMargin: z.number().min(0).max(8).optional(),
  qrErrorCorrection: z.enum(['L', 'M', 'Q', 'H']).optional(),
  shapeKind: z.enum(['rect', 'rounded_rect', 'ellipse', 'line']).optional(),
});

export const templateElementSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(120),
  type: elementTypeSchema,
  mode: z.enum(['static', 'dynamic']),
  fieldKey: z.string().max(80).optional(),
  staticValue: z.string().max(5000).optional(),
  sampleValue: z.string().max(1000).optional(),
  defaultValue: z.string().max(1000).optional(),
  required: z.boolean(),
  qrMode: z.enum(['field', 'url', 'text', 'template']).optional(),
  qrTemplate: z.string().max(2000).optional(),
  dateFormat: dateFormatSchema.optional(),
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().positive().max(20000),
  height: z.number().finite().positive().max(20000),
  rotation: z.number().finite().min(-360).max(360),
  zIndex: z.number().finite(),
  visible: z.boolean(),
  locked: z.boolean(),
  assetId: z.string().max(120).optional(),
  style: elementStyleSchema,
});

export const pageBackgroundSchema = z.object({
  kind: z.enum(['none', 'image', 'pdf']),
  assetId: z.string().max(120).optional(),
  pdfPageIndex: z.number().int().min(0).optional(),
  originalWidth: z.number().positive().optional(),
  originalHeight: z.number().positive().optional(),
  mimeType: z.string().max(100).optional(),
  color: z.string().max(40),
  placement: z.object({
    fit: backgroundFitSchema,
    x: z.number().finite(),
    y: z.number().finite(),
    scale: z.number().finite().positive().max(50),
  }),
});

export const templatePageSchema = z.object({
  id: z.string().min(1).max(100),
  label: z.string().min(1).max(80),
  background: pageBackgroundSchema,
  elements: z.array(templateElementSchema).max(500),
});

export const templateDocumentSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(160),
  documentType: documentTypeSchema,
  schemaVersion: z.number().int().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  dimensions: z.object({
    width: z.number().positive().max(20000),
    height: z.number().positive().max(20000),
    unit: unitSchema,
    dpi: z.number().min(36).max(1200),
    orientation: orientationSchema,
  }),
  physical: z.object({
    widthMm: z.number().positive().max(5000),
    heightMm: z.number().positive().max(5000),
  }),
  canonical: z.object({
    width: z.number().positive().max(25000),
    height: z.number().positive().max(25000),
    dpi: z.number().positive(),
  }),
  pages: z.array(templatePageSchema).min(1).max(50),
  thumbnailAssetId: z.string().max(120).optional(),
  isDemo: z.boolean().optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
});

export const portableManifestSchema = z.object({
  format: z.literal('templateflow'),
  formatVersion: z.number().int().min(1).max(10),
  schemaVersion: z.number().int().min(1),
  exportedAt: z.string(),
  templateName: z.string().min(1).max(160),
  includesRecipientData: z.literal(false).optional(),
  assets: z.array(
    z.object({
      id: z.string().min(1).max(120),
      path: z.string().min(1).max(260),
      kind: z.enum(['background_image', 'background_pdf', 'static_image', 'thumbnail', 'pdf_preview']),
      name: z.string().max(200),
      mimeType: z.string().max(100),
      size: z.number().int().nonnegative(),
      width: z.number().optional(),
      height: z.number().optional(),
      pageCount: z.number().int().optional(),
    }),
  ),
  thumbnailPath: z.string().max(260).optional(),
});

export function migrateTemplate(raw: unknown): TemplateDocument {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Template data must be a JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  const version = typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 1;

  if (version > TEMPLATE_SCHEMA_VERSION) {
    throw new Error(
      `This template requires schema version ${version}, which is newer than this app supports (v${TEMPLATE_SCHEMA_VERSION}).`,
    );
  }

  // Future migrations go here (e.g., if (version === 0) ...).
  const candidate = {
    ...obj,
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
  };

  const parsed = templateDocumentSchema.safeParse(candidate);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const path = firstIssue?.path.join('.') || 'root';
    throw new Error(`Invalid template structure at "${path}": ${firstIssue?.message ?? 'validation failed'}.`);
  }

  return parsed.data;
}

export function sanitizeFieldKey(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'field';
}

export function getTemplateDynamicFields(template: TemplateDocument): Array<{
  elementId: string;
  fieldKey: string;
  name: string;
  type: 'text' | 'image' | 'qrcode';
  required: boolean;
  pageLabel: string;
  dateFormat?: TemplateDocument['pages'][number]['elements'][number]['dateFormat'];
}> {
  const result: Array<{
    elementId: string;
    fieldKey: string;
    name: string;
    type: 'text' | 'image' | 'qrcode';
    required: boolean;
    pageLabel: string;
    dateFormat?: TemplateDocument['pages'][number]['elements'][number]['dateFormat'];
  }> = [];
  const seenKeys = new Set<string>();

  for (const page of template.pages) {
    for (const el of page.elements) {
      if (el.mode !== 'dynamic') continue;
      if (el.type === 'shape') continue;
      if (el.type === 'qrcode') {
        if (el.qrMode === 'url' || el.qrMode === 'text') continue;
        if (el.qrMode === 'template') {
          // Extract {{key}} placeholders from template expression
          const matches = (el.qrTemplate ?? '').matchAll(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g);
          for (const m of matches) {
            const k = sanitizeFieldKey(m[1]);
            if (!seenKeys.has(k)) {
              seenKeys.add(k);
              result.push({
                elementId: el.id,
                fieldKey: k,
                name: `${el.name} (${k})`,
                type: 'text',
                required: el.required,
                pageLabel: page.label,
              });
            }
          }
          continue;
        }
      }
      const key = el.fieldKey ? sanitizeFieldKey(el.fieldKey) : sanitizeFieldKey(el.name);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      result.push({
        elementId: el.id,
        fieldKey: key,
        name: el.name,
        type: el.type,
        required: el.required,
        pageLabel: page.label,
        dateFormat: el.dateFormat,
      });
    }
  }
  return result;
}
