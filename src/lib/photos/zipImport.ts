import type { PhotoAsset } from '../../types/spreadsheet';
import { createId } from '../templates/defaults';
import { ALLOWED_IMAGE_EXTS, getExtension, isUnsafeZipPath } from '../validation/files';
import { stripExtension } from './match';

function mimeFromExt(ext: string): string {
  switch (ext) {
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.jpg':
    case '.jpeg':
    default:
      return 'image/jpeg';
  }
}

export interface PhotoImportResult {
  photos: PhotoAsset[];
  skipped: Array<{ name: string; reason: string }>;
}

export async function importPhotosFromZip(
  zipFile: File,
  limits: {
    maxPhotoSizeMb: number;
    maxPhotoCount: number;
    maxDecompressedMb: number;
  },
): Promise<PhotoImportResult> {
  const { default: JSZip } = await import('jszip');
  let zip: import('jszip');
  try {
    zip = await JSZip.loadAsync(zipFile);
  } catch {
    throw new Error('Could not read the ZIP file. Ensure it is a valid, uncorrupted ZIP archive.');
  }

  const maxSingleBytes = limits.maxPhotoSizeMb * 1024 * 1024;
  const maxTotalBytes = limits.maxDecompressedMb * 1024 * 1024;

  const photos: PhotoAsset[] = [];
  const skipped: Array<{ name: string; reason: string }> = [];
  let totalBytes = 0;

  const entries = Object.values(zip.files);
  for (const entry of entries) {
    if (entry.dir) continue;
    const rawName = entry.name;

    // Ignore macOS metadata folders cleanly
    if (rawName.startsWith('__MACOSX/') || rawName.endsWith('.DS_Store')) continue;

    if (isUnsafeZipPath(rawName)) {
      skipped.push({ name: rawName, reason: 'Unsafe ZIP path rejected.' });
      continue;
    }

    const leafName = rawName.replace(/\\/g, '/').split('/').pop() ?? rawName;
    const ext = getExtension(leafName);
    if (!ALLOWED_IMAGE_EXTS.includes(ext)) {
      skipped.push({ name: leafName, reason: 'Unsupported file type (allowed: PNG, JPG, JPEG, WebP).' });
      continue;
    }

    if (photos.length >= limits.maxPhotoCount) {
      skipped.push({ name: leafName, reason: `Exceeded maximum photo count (${limits.maxPhotoCount}).` });
      continue;
    }

    const uint8 = await entry.async('uint8array');
    if (uint8.byteLength === 0) {
      skipped.push({ name: leafName, reason: 'Empty file.' });
      continue;
    }
    if (uint8.byteLength > maxSingleBytes) {
      skipped.push({ name: leafName, reason: `Exceeds ${limits.maxPhotoSizeMb} MB limit.` });
      continue;
    }
    totalBytes += uint8.byteLength;
    if (totalBytes > maxTotalBytes) {
      throw new Error(
        `Photo ZIP exceeds the ${limits.maxDecompressedMb} MB decompressed safety limit. Split the photos into smaller ZIP archives.`,
      );
    }

    const mimeType = mimeFromExt(ext);
    const blob = new Blob([uint8 as BlobPart], { type: mimeType });
    photos.push({
      id: createId('photo'),
      fileName: leafName,
      baseName: stripExtension(leafName),
      mimeType,
      size: blob.size,
      blob,
    });
  }

  return { photos, skipped };
}
