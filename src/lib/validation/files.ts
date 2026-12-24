export const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const ALLOWED_IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp'];
export const ALLOWED_TEMPLATE_BG_EXTS = ['.png', '.jpg', '.jpeg', '.pdf'];
export const ALLOWED_SPREADSHEET_EXTS = ['.xlsx', '.xls', '.csv'];

export function getExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot >= 0 ? filename.slice(dot).toLowerCase() : '';
}

export function isUnsafeZipPath(entryPath: string): boolean {
  if (!entryPath) return true;
  if (entryPath.includes('\0')) return true;
  if (entryPath.startsWith('/') || entryPath.startsWith('\\')) return true;
  if (/^[a-zA-Z]:/.test(entryPath)) return true; // Windows drive letter
  const normalized = entryPath.replace(/\\/g, '/');
  const parts = normalized.split('/');
  if (parts.some((p) => p === '..')) return true;
  return false;
}

export function validateBackgroundFile(file: File, maxSizeMb = 40): { ok: true; kind: 'image' | 'pdf' } | { ok: false; error: string } {
  const ext = getExtension(file.name);
  if (!ALLOWED_TEMPLATE_BG_EXTS.includes(ext)) {
    return { ok: false, error: `Unsupported file type "${ext || file.type}". Please upload a PNG, JPG, JPEG, or PDF file.` };
  }
  if (file.size === 0) {
    return { ok: false, error: 'The selected file is empty.' };
  }
  if (file.size > maxSizeMb * 1024 * 1024) {
    return { ok: false, error: `File exceeds the ${maxSizeMb} MB limit.` };
  }
  if (ext === '.pdf' || file.type === 'application/pdf') {
    return { ok: true, kind: 'pdf' };
  }
  return { ok: true, kind: 'image' };
}

export function validateImageFile(file: File, maxSizeMb = 10): { ok: true } | { ok: false; error: string } {
  const ext = getExtension(file.name);
  const validExt = ALLOWED_IMAGE_EXTS.includes(ext);
  const validMime = !file.type || ALLOWED_IMAGE_TYPES.includes(file.type);
  if (!validExt || !validMime) {
    return { ok: false, error: `Unsupported image "${file.name}". Allowed: PNG, JPG, JPEG, WebP.` };
  }
  if (file.size === 0) {
    return { ok: false, error: `"${file.name}" is empty.` };
  }
  if (file.size > maxSizeMb * 1024 * 1024) {
    return { ok: false, error: `"${file.name}" exceeds the ${maxSizeMb} MB size limit.` };
  }
  return { ok: true };
}

export function validateSpreadsheetFile(file: File, maxSizeMb = 25): { ok: true } | { ok: false; error: string } {
  const ext = getExtension(file.name);
  if (!ALLOWED_SPREADSHEET_EXTS.includes(ext)) {
    return { ok: false, error: `Unsupported spreadsheet "${file.name}". Please upload a .xlsx, .xls, or .csv file.` };
  }
  if (file.size === 0) {
    return { ok: false, error: 'The spreadsheet file is empty.' };
  }
  if (file.size > maxSizeMb * 1024 * 1024) {
    return { ok: false, error: `Spreadsheet exceeds the ${maxSizeMb} MB size limit.` };
  }
  return { ok: true };
}

export async function readImageDimensions(blob: Blob): Promise<{ width: number; height: number }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      const result = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return result;
    } catch {
      // Fallback to HTMLImageElement
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image dimensions.'));
    };
    img.src = url;
  });
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, i);
  return `${value >= 10 || i === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
}
