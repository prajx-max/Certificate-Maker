const INVALID_FILENAME_CHARS = /[<>:"/\\|?*\x00-\x1f]/g;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export function sanitizeFilenameSegment(input: string, maxLen = 80): string {
  const cleaned = input
    .normalize('NFC')
    .replace(INVALID_FILENAME_CHARS, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '');
  if (!cleaned) return 'document';
  const truncated = cleaned.slice(0, maxLen).replace(/[._]+$/g, '') || 'document';
  return WINDOWS_RESERVED.test(truncated) ? `_${truncated}` : truncated;
}

export function buildFilename(
  pattern: string,
  values: Record<string, string>,
  fallbackIndex: number,
  extension: string,
  pageSuffix?: string,
): string {
  const trimmed = pattern.trim() || '{full_name}_{student_id}';
  // Replace {key} or {{key}} tokens case-insensitively
  const lowerValues = new Map<string, string>();
  for (const [k, v] of Object.entries(values)) {
    lowerValues.set(k.toLowerCase(), v);
  }
  lowerValues.set('index', String(fallbackIndex).padStart(3, '0'));
  lowerValues.set('row', String(fallbackIndex));

  let expanded = trimmed.replace(/\{\{?\s*([a-zA-Z0-9_.-]+)\s*\}?\}/g, (_match, rawKey: string) => {
    const val = lowerValues.get(rawKey.toLowerCase());
    return val ? val.trim() : '';
  });

  // Strip extension if user typed one in the pattern
  expanded = expanded.replace(/\.(pdf|png|jpg|jpeg)$/i, '');
  // Clean leftover underscores from missing tokens
  expanded = expanded.replace(/_+/g, '_').replace(/^[_-]+|[_-]+$/g, '');

  const base = expanded ? sanitizeFilenameSegment(expanded) : `document_${String(fallbackIndex).padStart(3, '0')}`;
  const suffix = pageSuffix ? `_${sanitizeFilenameSegment(pageSuffix, 24)}` : '';
  const cleanExt = extension.replace(/^\./, '').toLowerCase();
  return `${base}${suffix}.${cleanExt}`;
}

export class UniqueFilenameAllocator {
  private used = new Map<string, number>();

  allocate(desired: string): string {
    const key = desired.toLowerCase();
    const count = this.used.get(key) ?? 0;
    if (count === 0) {
      this.used.set(key, 1);
      return desired;
    }
    this.used.set(key, count + 1);
    const dot = desired.lastIndexOf('.');
    const base = dot >= 0 ? desired.slice(0, dot) : desired;
    const ext = dot >= 0 ? desired.slice(dot) : '';
    let n = count + 1;
    let candidate = `${base}_${n}${ext}`;
    while (this.used.has(candidate.toLowerCase())) {
      n += 1;
      candidate = `${base}_${n}${ext}`;
    }
    this.used.set(candidate.toLowerCase(), 1);
    return candidate;
  }

  reset(): void {
    this.used.clear();
  }
}
