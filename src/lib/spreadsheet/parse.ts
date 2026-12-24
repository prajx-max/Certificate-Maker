import type { ParsedSheetData, SpreadsheetRecord } from '../../types/spreadsheet';
import { createId } from '../templates/defaults';
import { getExtension } from '../validation/files';

/**
 * RFC-4180 compliant CSV parser that preserves leading zeros, Unicode,
 * quoted fields, escaped quotes, and multiline values without ever
 * coercing strings into numbers or evaluating formulas.
 */
export function parseCsvToRows(text: string): string[][] {
  // Strip UTF-8 BOM if present
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  // Filter out trailing completely empty rows
  while (rows.length > 0 && rows[rows.length - 1].every((c) => c.trim() === '')) {
    rows.pop();
  }
  return rows;
}

/**
 * Detect the most likely header row among the first 10 rows.
 * Chooses the first non-empty row with the highest number of non-empty text cells.
 */
export function detectHeaderRowIndex(rawRows: string[][]): number {
  const limit = Math.min(10, rawRows.length);
  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < limit; i++) {
    const row = rawRows[i];
    const nonEmpty = row.filter((c) => c.trim().length > 0);
    if (nonEmpty.length === 0) continue;
    const uniqueCount = new Set(nonEmpty.map((c) => c.trim().toLowerCase())).size;
    // Slight preference for earlier rows when tied
    const score = uniqueCount * 2 + nonEmpty.length - i * 0.1;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function normalizeHeaders(rawHeaderRow: string[], columnCount: number): string[] {
  const used = new Map<string, number>();
  const headers: string[] = [];
  for (let c = 0; c < columnCount; c++) {
    const raw = (rawHeaderRow[c] ?? '').trim();
    const base = raw || `Column_${c + 1}`;
    const key = base.toLowerCase();
    const count = used.get(key) ?? 0;
    used.set(key, count + 1);
    headers.push(count === 0 ? base : `${base}_${count + 1}`);
  }
  return headers;
}

export function buildRecordsFromRows(
  rawRows: string[][],
  headerRowIndex: number,
): { headers: string[]; records: SpreadsheetRecord[] } {
  if (rawRows.length === 0) {
    return { headers: [], records: [] };
  }
  const safeHeaderIdx = Math.max(0, Math.min(rawRows.length - 1, headerRowIndex));
  const maxCols = rawRows.reduce((max, r) => Math.max(max, r.length), 0);
  const headers = normalizeHeaders(rawRows[safeHeaderIdx] ?? [], maxCols);
  const records: SpreadsheetRecord[] = [];

  for (let i = safeHeaderIdx + 1; i < rawRows.length; i++) {
    const row = rawRows[i];
    if (row.every((cell) => (cell ?? '').trim() === '')) continue;
    const values: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      values[headers[c]] = (row[c] ?? '').toString();
    }
    records.push({
      rowIndex: i + 1, // 1-based row number in original sheet
      id: createId('row'),
      values,
      excluded: false,
    });
  }
  return { headers, records };
}

function sheetToPreservedRows(sheet: import('xlsx').WorkSheet, XLSX: typeof import('xlsx')): string[][] {
  const ref = sheet['!ref'];
  if (!ref) return [];
  const range = XLSX.utils.decode_range(ref);
  const rows: string[][] = [];

  for (let r = range.s.r; r <= range.e.r; r++) {
    const row: string[] = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[addr];
      if (!cell) {
        row.push('');
        continue;
      }
      // Prefer formatted display text (cell.w) to preserve leading zeros (e.g. "001"),
      // custom date formats, and text representations. Never evaluate formulas.
      if (cell.t === 's' && typeof cell.v === 'string') {
        row.push(cell.v);
      } else if (typeof cell.w === 'string') {
        row.push(cell.w);
      } else if (cell.v === undefined || cell.v === null) {
        row.push('');
      } else if (cell.v instanceof Date) {
        row.push(cell.v.toISOString().slice(0, 10));
      } else {
        row.push(String(cell.v));
      }
    }
    rows.push(row);
  }

  while (rows.length > 0 && rows[rows.length - 1].every((c) => c.trim() === '')) {
    rows.pop();
  }
  return rows;
}

export async function parseSpreadsheetFile(
  file: File,
  selectedSheetName?: string,
  overrideHeaderRowIndex?: number,
): Promise<ParsedSheetData> {
  const ext = getExtension(file.name);

  if (ext === '.csv') {
    const text = await file.text();
    const rawRows = parseCsvToRows(text);
    const headerRowIndex = overrideHeaderRowIndex ?? detectHeaderRowIndex(rawRows);
    const { headers, records } = buildRecordsFromRows(rawRows, headerRowIndex);
    return {
      fileName: file.name,
      sheetNames: ['CSV'],
      selectedSheet: 'CSV',
      rawRows,
      headerRowIndex,
      headers,
      records,
    };
  }

  const XLSX = await import('xlsx');
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, {
    type: 'array',
    cellFormula: false, // do not parse/execute formulas
    cellHTML: false,
    cellDates: false, // keep cell.w / serial formatting predictable
    bookVBA: false, // ignore macros completely
    WTF: false,
  });

  const sheetNames = workbook.SheetNames;
  if (sheetNames.length === 0) {
    throw new Error('This workbook contains no worksheets.');
  }

  const targetSheet =
    selectedSheetName && sheetNames.includes(selectedSheetName) ? selectedSheetName : sheetNames[0];
  const sheet = workbook.Sheets[targetSheet];
  const rawRows = sheetToPreservedRows(sheet, XLSX);
  const headerRowIndex = overrideHeaderRowIndex ?? detectHeaderRowIndex(rawRows);
  const { headers, records } = buildRecordsFromRows(rawRows, headerRowIndex);

  return {
    fileName: file.name,
    sheetNames,
    selectedSheet: targetSheet,
    rawRows,
    headerRowIndex,
    headers,
    records,
  };
}

export async function loadWorkbookSheetRows(file: File, sheetName: string): Promise<string[][]> {
  const ext = getExtension(file.name);
  if (ext === '.csv') {
    return parseCsvToRows(await file.text());
  }
  const XLSX = await import('xlsx');
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, {
    type: 'array',
    cellFormula: false,
    cellHTML: false,
    cellDates: false,
    bookVBA: false,
  });
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) throw new Error(`Worksheet "${sheetName}" was not found.`);
  return sheetToPreservedRows(sheet, XLSX);
}
