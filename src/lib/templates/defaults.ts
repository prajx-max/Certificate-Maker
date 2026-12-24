import {
  TEMPLATE_SCHEMA_VERSION,
  type AppSettings,
  type DocumentType,
  type ElementType,
  type Orientation,
  type ShapeKind,
  type TemplateDocument,
  type TemplateElement,
  type TemplatePage,
  type Unit,
} from '../../types/template';
import { buildDimensions, ptToCanonical } from '../units/convert';

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  id: 'app',
  defaultUnit: 'mm',
  defaultExportFormat: 'pdf',
  defaultDpi: 300,
  saveHistory: true,
  maxHistoryEntries: 30,
  maxPhotoSizeMb: 10,
  maxPhotoCount: 2000,
  maxZipDecompressedMb: 250,
};

export function createBlankPage(label = 'Page 1', color = '#ffffff'): TemplatePage {
  return {
    id: createId('page'),
    label,
    background: {
      kind: 'none',
      color,
      placement: { fit: 'fill', x: 0, y: 0, scale: 1 },
    },
    elements: [],
  };
}

export function createBlankTemplate(params: {
  name: string;
  documentType: DocumentType;
  width: number;
  height: number;
  unit: Unit;
  dpi?: number;
  orientation?: Orientation;
  doubleSided?: boolean;
  pageCount?: number;
}): TemplateDocument {
  const dpi = params.dpi ?? 300;
  const orientation: Orientation = params.orientation ?? (params.width >= params.height ? 'landscape' : 'portrait');
  const { physical, canonical } = buildDimensions(params.width, params.height, params.unit, dpi);
  const now = new Date().toISOString();

  const pages: TemplatePage[] = [];
  if (params.doubleSided) {
    pages.push(createBlankPage('Front'));
    pages.push(createBlankPage('Back'));
  } else {
    const count = Math.max(1, params.pageCount ?? 1);
    for (let i = 0; i < count; i++) {
      pages.push(createBlankPage(count === 1 ? 'Page 1' : `Page ${i + 1}`));
    }
  }

  return {
    id: createId('tpl'),
    name: params.name.trim() || 'Untitled Template',
    documentType: params.documentType,
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    dimensions: {
      width: params.width,
      height: params.height,
      unit: params.unit,
      dpi,
      orientation,
    },
    physical,
    canonical,
    pages,
  };
}

export function createElement(
  type: ElementType,
  mode: 'static' | 'dynamic',
  canvasWidth: number,
  canvasHeight: number,
  zIndex: number,
  options?: {
    fieldKey?: string;
    name?: string;
    shapeKind?: ShapeKind;
    staticValue?: string;
    assetId?: string;
  },
): TemplateElement {
  const baseScale = Math.min(canvasWidth, canvasHeight);
  const isSmallCard = canvasWidth < 450 && canvasHeight < 450;

  if (type === 'text') {
    const fontSizePt = isSmallCard ? 10 : Math.round(Math.max(12, Math.min(28, baseScale * 0.036)));
    const width = Math.round(canvasWidth * 0.48);
    const height = Math.round(ptToCanonical(fontSizePt) * 1.6);
    const fieldKey = mode === 'dynamic' ? options?.fieldKey ?? 'full_name' : undefined;
    return {
      id: createId('el'),
      name: options?.name ?? (mode === 'dynamic' ? 'Full Name' : 'Text Label'),
      type: 'text',
      mode,
      fieldKey,
      staticValue: mode === 'static' ? options?.staticValue ?? 'Sample Text' : undefined,
      sampleValue: mode === 'dynamic' ? 'Aarav Rao' : undefined,
      defaultValue: '',
      required: mode === 'dynamic',
      dateFormat: 'original',
      x: Math.round((canvasWidth - width) / 2),
      y: Math.round((canvasHeight - height) / 2),
      width,
      height,
      rotation: 0,
      zIndex,
      visible: true,
      locked: false,
      style: {
        fontFamily: 'Inter Variable',
        fontSizePt,
        fontWeight: mode === 'dynamic' ? '700' : '400',
        fontStyle: 'normal',
        color: '#0f172a',
        textAlign: 'center',
        verticalAlign: 'middle',
        lineHeight: 1.2,
        letterSpacing: 0,
        wordWrap: true,
        overflow: 'shrink',
        opacity: 1,
      },
    };
  }

  if (type === 'image') {
    const size = Math.round(baseScale * (isSmallCard ? 0.36 : 0.22));
    return {
      id: createId('el'),
      name: options?.name ?? (mode === 'dynamic' ? 'Recipient Photo' : 'Logo / Image'),
      type: 'image',
      mode,
      fieldKey: mode === 'dynamic' ? options?.fieldKey ?? 'photo' : undefined,
      required: mode === 'dynamic',
      assetId: options?.assetId,
      x: Math.round((canvasWidth - size) / 2),
      y: Math.round((canvasHeight - size) / 2),
      width: size,
      height: mode === 'dynamic' ? Math.round(size * 1.15) : size,
      rotation: 0,
      zIndex,
      visible: true,
      locked: false,
      style: {
        imageFit: mode === 'dynamic' ? 'cover' : 'contain',
        cornerRadius: mode === 'dynamic' ? 6 : 0,
        stroke: mode === 'dynamic' ? '#cbd5e1' : undefined,
        strokeWidth: mode === 'dynamic' ? 1 : 0,
        fill: '#f1f5f9',
        opacity: 1,
      },
    };
  }

  if (type === 'qrcode') {
    const size = Math.round(baseScale * (isSmallCard ? 0.32 : 0.16));
    return {
      id: createId('el'),
      name: options?.name ?? 'QR Code',
      type: 'qrcode',
      mode: 'dynamic',
      fieldKey: options?.fieldKey ?? 'student_id',
      qrMode: 'field',
      qrTemplate: '{{student_id}}',
      sampleValue: '001',
      required: false,
      x: Math.round(canvasWidth - size - canvasWidth * 0.06),
      y: Math.round(canvasHeight - size - canvasHeight * 0.08),
      width: size,
      height: size,
      rotation: 0,
      zIndex,
      visible: true,
      locked: false,
      style: {
        qrForeground: '#0f172a',
        qrBackground: '#ffffff',
        qrMargin: 2,
        qrErrorCorrection: 'M',
        opacity: 1,
        cornerRadius: 4,
      },
    };
  }

  // shape
  const shapeKind: ShapeKind = options?.shapeKind ?? 'rect';
  const width = shapeKind === 'line' ? Math.round(canvasWidth * 0.5) : Math.round(canvasWidth * 0.28);
  const height = shapeKind === 'line' ? 4 : Math.round(baseScale * 0.2);
  return {
    id: createId('el'),
    name:
      options?.name ??
      (shapeKind === 'ellipse'
        ? 'Circle / Ellipse'
        : shapeKind === 'rounded_rect'
          ? 'Rounded Box'
          : shapeKind === 'line'
            ? 'Divider Line'
            : 'Rectangle'),
    type: 'shape',
    mode: 'static',
    required: false,
    x: Math.round((canvasWidth - width) / 2),
    y: Math.round((canvasHeight - height) / 2),
    width,
    height,
    rotation: 0,
    zIndex,
    visible: true,
    locked: false,
    style: {
      shapeKind,
      fill: shapeKind === 'line' ? '#4f46e5' : '#e0e7ff',
      stroke: shapeKind === 'line' ? '#4f46e5' : '#4f46e5',
      strokeWidth: shapeKind === 'line' ? 2 : 1,
      cornerRadius: shapeKind === 'rounded_rect' ? 12 : 0,
      opacity: 1,
    },
  };
}
