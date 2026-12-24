export type DocumentType =
  | 'student_id'
  | 'employee_id'
  | 'certificate'
  | 'event_badge'
  | 'membership_card'
  | 'custom';

export type Unit = 'mm' | 'in' | 'px';

export type Orientation = 'landscape' | 'portrait';

export type BackgroundFit = 'fit' | 'fill' | 'manual';

export type ElementType = 'text' | 'image' | 'qrcode' | 'shape';

export type ShapeKind = 'rect' | 'rounded_rect' | 'ellipse' | 'line';

export type TextAlign = 'left' | 'center' | 'right';

export type FontWeight = '400' | '500' | '600' | '700' | '800';

export type OverflowMode = 'shrink' | 'wrap' | 'truncate' | 'warn';

export type ImageFit = 'contain' | 'cover';

export type QRMode = 'field' | 'url' | 'text' | 'template';

export type DateFormat = 'original' | 'YYYY-MM-DD' | 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'DD MMM YYYY' | 'MMMM D, YYYY';

export interface PhysicalDimensions {
  widthMm: number;
  heightMm: number;
}

export interface DisplayDimensions {
  width: number;
  height: number;
  unit: Unit;
  dpi: number;
  orientation: Orientation;
}

export interface CanonicalDimensions {
  width: number;
  height: number;
  dpi: number; // Always 96 (CANONICAL_DPI)
}

export interface BackgroundPlacement {
  fit: BackgroundFit;
  x: number; // canonical px offset (used in manual mode)
  y: number;
  scale: number;
}

export interface PageBackground {
  kind: 'none' | 'image' | 'pdf';
  assetId?: string;
  pdfPageIndex?: number; // 0-based page index inside the uploaded PDF asset
  originalWidth?: number;
  originalHeight?: number;
  mimeType?: string;
  color: string; // fallback/canvas background color
  placement: BackgroundPlacement;
}

export interface ElementStyle {
  // Typography
  fontFamily?: string;
  fontSizePt?: number; // typographic points (1pt = 1/72 in)
  fontWeight?: FontWeight;
  fontStyle?: 'normal' | 'italic';
  color?: string;
  textAlign?: TextAlign;
  verticalAlign?: 'top' | 'middle' | 'bottom';
  lineHeight?: number;
  letterSpacing?: number;
  wordWrap?: boolean;
  overflow?: OverflowMode;
  // Shared box / stroke / fill
  fill?: string;
  opacity?: number; // 0..1
  stroke?: string;
  strokeWidth?: number; // canonical px
  cornerRadius?: number; // canonical px
  // Image
  imageFit?: ImageFit;
  // QR code
  qrForeground?: string;
  qrBackground?: string;
  qrMargin?: number; // quiet zone modules (0..8)
  qrErrorCorrection?: 'L' | 'M' | 'Q' | 'H';
  // Shape
  shapeKind?: ShapeKind;
}

export interface TemplateElement {
  id: string;
  name: string;
  type: ElementType;
  mode: 'static' | 'dynamic';
  fieldKey?: string;
  staticValue?: string;
  sampleValue?: string;
  defaultValue?: string;
  required: boolean;
  // QR-specific configuration
  qrMode?: QRMode;
  qrTemplate?: string;
  // Optional date formatting hint for dynamic text fields
  dateFormat?: DateFormat;
  // Canonical coordinates & transform
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number; // degrees clockwise
  // Ordering & states
  zIndex: number;
  visible: boolean;
  locked: boolean;
  // Static image/logo asset reference
  assetId?: string;
  // Style bundle
  style: ElementStyle;
}

export interface TemplatePage {
  id: string;
  label: string; // e.g., "Front", "Back", "Page 1"
  background: PageBackground;
  elements: TemplateElement[];
}

export const TEMPLATE_SCHEMA_VERSION = 1;

export interface TemplateDocument {
  id: string;
  name: string;
  documentType: DocumentType;
  schemaVersion: number;
  createdAt: string; // ISO
  updatedAt: string; // ISO
  dimensions: DisplayDimensions;
  physical: PhysicalDimensions;
  canonical: CanonicalDimensions;
  pages: TemplatePage[];
  thumbnailAssetId?: string;
  isDemo?: boolean;
  tags?: string[];
}

export interface StoredAsset {
  id: string;
  templateId?: string;
  kind: 'background_image' | 'background_pdf' | 'static_image' | 'thumbnail' | 'pdf_preview';
  name: string;
  mimeType: string;
  size: number;
  width?: number;
  height?: number;
  pageCount?: number;
  blob: Blob;
  createdAt: string;
}

export interface AppSettings {
  id: 'app';
  defaultUnit: Unit;
  defaultExportFormat: 'pdf' | 'png' | 'jpg';
  defaultDpi: number;
  saveHistory: boolean;
  maxHistoryEntries: number;
  maxPhotoSizeMb: number;
  maxPhotoCount: number;
  maxZipDecompressedMb: number;
}

export interface GenerationHistoryEntry {
  id: string;
  templateId: string;
  templateName: string;
  createdAt: string;
  recordCount: number;
  successCount: number;
  failedCount: number;
  format: string;
  dpi: number;
}

export interface SavedBatch {
  id: string;
  templateId: string;
  name: string;
  createdAt: string;
  headers: string[];
  rows: Record<string, string>[];
  mappings: Record<string, string>;
  dateFormat: DateFormat;
  photoColumn?: string;
}
