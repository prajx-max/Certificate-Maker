import type {
  PhotoAsset,
  PhotoMatchState,
  PhotoMatchStrategy,
  SpreadsheetRecord,
} from '../../types/spreadsheet';

export function stripExtension(fileName: string): string {
  const normalized = fileName.replace(/\\/g, '/').split('/').pop() ?? fileName;
  const dot = normalized.lastIndexOf('.');
  return dot > 0 ? normalized.slice(0, dot) : normalized;
}

export function normalizeMatchKey(value: string): string {
  return value.trim().toLowerCase();
}

export function detectDuplicatePhotoNames(photos: PhotoAsset[]): {
  photos: PhotoAsset[];
  duplicateFileNames: string[];
} {
  const counts = new Map<string, number>();
  for (const p of photos) {
    const key = normalizeMatchKey(p.baseName);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const dupes = Array.from(counts.entries())
    .filter(([, count]) => count > 1)
    .map(([name]) => name);
  const dupeSet = new Set(dupes);
  return {
    photos: photos.map((p) => ({
      ...p,
      duplicate: dupeSet.has(normalizeMatchKey(p.baseName)),
    })),
    duplicateFileNames: dupes,
  };
}

export function matchPhotosToRecords(
  records: SpreadsheetRecord[],
  photos: PhotoAsset[],
  options: {
    strategy: PhotoMatchStrategy;
    matchColumn: string;
    manualOverrides?: Record<string, string>; // rowId -> photoId ('' means cleared)
  },
): PhotoMatchState {
  const { photos: markedPhotos, duplicateFileNames } = detectDuplicatePhotoNames(photos);

  const byFullName = new Map<string, PhotoAsset>();
  const byBaseName = new Map<string, PhotoAsset>();
  for (const photo of markedPhotos) {
    const fullKey = normalizeMatchKey(photo.fileName);
    const baseKey = normalizeMatchKey(photo.baseName);
    if (!byFullName.has(fullKey)) byFullName.set(fullKey, photo);
    if (!byBaseName.has(baseKey)) byBaseName.set(baseKey, photo);
  }

  const assignments: Record<string, string> = {};
  const photoUsage: Record<string, string[]> = {};
  const missingPhotoRowIds: string[] = [];

  for (const record of records) {
    if (record.excluded) continue;

    // Respect explicit manual override first
    if (options.manualOverrides && Object.prototype.hasOwnProperty.call(options.manualOverrides, record.id)) {
      const overrideId = options.manualOverrides[record.id];
      if (overrideId && markedPhotos.some((p) => p.id === overrideId)) {
        assignments[record.id] = overrideId;
        photoUsage[overrideId] = [...(photoUsage[overrideId] ?? []), record.id];
        continue;
      }
      if (overrideId === '') {
        missingPhotoRowIds.push(record.id);
        continue;
      }
    }

    const rawCandidate = options.matchColumn ? (record.values[options.matchColumn] ?? '').trim() : '';
    let matched: PhotoAsset | undefined;

    if (rawCandidate) {
      const normFull = normalizeMatchKey(rawCandidate);
      const normBase = normalizeMatchKey(stripExtension(rawCandidate));
      if (options.strategy === 'filename') {
        matched = byFullName.get(normFull) ?? byBaseName.get(normBase);
      } else if (options.strategy === 'id_column') {
        matched = byBaseName.get(normBase) ?? byFullName.get(normFull);
      } else {
        matched = byFullName.get(normFull) ?? byBaseName.get(normBase);
      }
    }

    if (matched) {
      assignments[record.id] = matched.id;
      photoUsage[matched.id] = [...(photoUsage[matched.id] ?? []), record.id];
    } else {
      missingPhotoRowIds.push(record.id);
    }
  }

  const unmatchedPhotoIds = markedPhotos
    .filter((p) => !photoUsage[p.id] || photoUsage[p.id].length === 0)
    .map((p) => p.id);

  return {
    photos: markedPhotos,
    duplicateFileNames,
    assignments,
    photoUsage,
    unmatchedPhotoIds,
    missingPhotoRowIds,
  };
}
