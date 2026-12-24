import type { FieldMapping, RowValidationIssue, SpreadsheetRecord } from '../../types/spreadsheet';

export function validateRecords(
  records: SpreadsheetRecord[],
  mappings: FieldMapping[],
  options?: {
    uniqueIdentifierColumn?: string;
    photoAssignments?: Record<string, string>;
    requirePhotos?: boolean;
  },
): RowValidationIssue[] {
  const issues: RowValidationIssue[] = [];
  const activeRecords = records.filter((r) => !r.excluded);

  // Required field checks
  for (const record of activeRecords) {
    for (const mapping of mappings) {
      if (!mapping.required) continue;
      if (mapping.elementType === 'image') {
        const hasAssignedPhoto = Boolean(options?.photoAssignments?.[record.id]);
        if (options?.requirePhotos && !hasAssignedPhoto) {
          issues.push({
            rowId: record.id,
            rowIndex: record.rowIndex,
            fieldKey: mapping.fieldKey,
            column: mapping.column,
            severity: 'warning',
            code: 'missing_photo',
            message: `Row ${record.rowIndex}: No photo matched for "${mapping.elementName}".`,
          });
        }
        continue;
      }

      if (!mapping.column) {
        issues.push({
          rowId: record.id,
          rowIndex: record.rowIndex,
          fieldKey: mapping.fieldKey,
          severity: 'error',
          code: 'missing_required',
          message: `Row ${record.rowIndex}: Required field "${mapping.elementName}" (${mapping.fieldKey}) is not mapped to a column.`,
        });
        continue;
      }

      const raw = (record.values[mapping.column] ?? '').trim();
      if (!raw) {
        issues.push({
          rowId: record.id,
          rowIndex: record.rowIndex,
          fieldKey: mapping.fieldKey,
          column: mapping.column,
          severity: 'error',
          code: 'missing_required',
          message: `Row ${record.rowIndex}: Missing required value for "${mapping.elementName}" (${mapping.column}).`,
        });
      }
    }
  }

  // Duplicate identifier checks
  const idColumn =
    options?.uniqueIdentifierColumn ||
    mappings.find((m) => /student_id|employee_id|member_id|badge_id|^id$|roll/i.test(m.fieldKey) && m.column)?.column;

  if (idColumn) {
    const seen = new Map<string, number[]>();
    for (const record of activeRecords) {
      const val = (record.values[idColumn] ?? '').trim();
      if (!val) continue;
      const list = seen.get(val) ?? [];
      list.push(record.rowIndex);
      seen.set(val, list);
    }
    for (const [idValue, rowIndices] of seen.entries()) {
      if (rowIndices.length > 1) {
        for (const row of activeRecords) {
          if ((row.values[idColumn] ?? '').trim() === idValue) {
            issues.push({
              rowId: row.id,
              rowIndex: row.rowIndex,
              column: idColumn,
              severity: 'warning',
              code: 'duplicate_id',
              message: `Row ${row.rowIndex}: Duplicate identifier "${idValue}" in "${idColumn}" (rows ${rowIndices.join(', ')}).`,
            });
          }
        }
      }
    }
  }

  return issues;
}
