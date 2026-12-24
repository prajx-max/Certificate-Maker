export type ExportMode = 'zip_png' | 'zip_jpg' | 'zip_pdf' | 'combined_pdf' | 'print_sheet_pdf' | 'individual';

export type IndividualFormat = 'pdf' | 'png' | 'jpg';

export interface PrintSheetConfig {
  enabled: boolean;
  pagePreset: 'a4_portrait' | 'a4_landscape' | 'letter_portrait' | 'letter_landscape';
  marginMm: number;
  gapXMmm: number;
  gapYMmm: number;
  cutMarks: boolean;
  frontBackMode: 'duplex_sheets' | 'front_only' | 'back_only' | 'interleaved';
}

export interface ExportOptions {
  mode: ExportMode;
  individualFormat: IndividualFormat;
  dpi: number;
  jpgQuality: number; // 0.5 .. 1
  filenamePattern: string; // e.g., "{full_name}_{student_id}"
  splitSize: number; // 0 = no split, otherwise max records per ZIP/PDF part
  includeFailedReport: boolean;
  includeAllPages: boolean; // front + back / multi-page
  pdfTextMode: 'auto' | 'raster'; // auto = vector WinAnsi + high-res Unicode fallback
  printSheet: PrintSheetConfig;
}

export interface FailedRecordReport {
  rowIndex: number;
  rowId: string;
  label: string;
  reason: string;
}

export interface GenerationProgress {
  phase: 'idle' | 'preparing' | 'rendering' | 'packaging' | 'done' | 'cancelled' | 'error';
  current: number;
  total: number;
  completed: number;
  failed: number;
  currentLabel: string;
  message?: string;
  failedRecords: FailedRecordReport[];
}

export interface RenderWarning {
  elementId: string;
  fieldKey?: string;
  pageIndex: number;
  code: 'overflow' | 'missing_photo' | 'missing_asset' | 'qr_contrast' | 'qr_quiet_zone' | 'qr_empty';
  message: string;
}
