import type { DateFormat } from './template';

export interface ParsedSheetData {
  fileName: string;
  sheetNames: string[];
  selectedSheet: string;
  rawRows: string[][];
  headerRowIndex: number;
  headers: string[];
  records: SpreadsheetRecord[];
}

export interface SpreadsheetRecord {
  rowIndex: number; // 1-based original spreadsheet row number
  id: string;
  values: Record<string, string>; // columnHeader -> raw string preserving leading zeros
  excluded: boolean;
}

export interface FieldMapping {
  elementId: string;
  fieldKey: string;
  elementName: string;
  elementType: 'text' | 'image' | 'qrcode';
  column: string; // empty string if unmapped
  required: boolean;
  dateFormat: DateFormat;
}

export interface RowValidationIssue {
  rowId: string;
  rowIndex: number;
  fieldKey?: string;
  column?: string;
  severity: 'error' | 'warning';
  code: 'missing_required' | 'duplicate_id' | 'missing_photo' | 'qr_empty';
  message: string;
}

export interface PhotoAsset {
  id: string;
  fileName: string;
  baseName: string; // filename without extension
  mimeType: string;
  size: number;
  blob: Blob;
  duplicate?: boolean;
}

export type PhotoMatchStrategy = 'column' | 'id_column' | 'filename';

export interface PhotoMatchState {
  photos: PhotoAsset[];
  duplicateFileNames: string[];
  // rowId -> photoAsset.id
  assignments: Record<string, string>;
  // photoAsset.id -> matched rowId[]
  photoUsage: Record<string, string[]>;
  unmatchedPhotoIds: string[];
  missingPhotoRowIds: string[];
}
