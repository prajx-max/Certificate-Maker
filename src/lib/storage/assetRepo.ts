import type { StoredAsset } from '../../types/template';
import { createId } from '../templates/defaults';
import { getDb, isQuotaError } from './db';

const urlCache = new Map<string, string>();

export async function saveAsset(input: {
  id?: string;
  templateId?: string;
  kind: StoredAsset['kind'];
  name: string;
  mimeType: string;
  blob: Blob;
  width?: number;
  height?: number;
  pageCount?: number;
}): Promise<StoredAsset> {
  const db = getDb();
  const asset: StoredAsset = {
    id: input.id ?? createId('asset'),
    templateId: input.templateId,
    kind: input.kind,
    name: input.name,
    mimeType: input.mimeType || input.blob.type || 'application/octet-stream',
    size: input.blob.size,
    width: input.width,
    height: input.height,
    pageCount: input.pageCount,
    blob: input.blob,
    createdAt: new Date().toISOString(),
  };
  try {
    await db.assets.put(asset);
    // Invalidate cached URL if overwritten
    const existing = urlCache.get(asset.id);
    if (existing) {
      URL.revokeObjectURL(existing);
      urlCache.delete(asset.id);
    }
    return asset;
  } catch (err) {
    if (isQuotaError(err)) {
      throw new Error('Browser storage is full. Please delete unused templates or export a backup to free space.');
    }
    throw err;
  }
}

export async function getAsset(assetId: string): Promise<StoredAsset | undefined> {
  const db = getDb();
  return db.assets.get(assetId);
}

export async function getAssetsByIds(assetIds: string[]): Promise<Map<string, StoredAsset>> {
  const unique = Array.from(new Set(assetIds.filter(Boolean)));
  const db = getDb();
  const list = await db.assets.bulkGet(unique);
  const map = new Map<string, StoredAsset>();
  for (const item of list) {
    if (item) map.set(item.id, item);
  }
  return map;
}

export async function getAssetsByTemplate(templateId: string): Promise<StoredAsset[]> {
  const db = getDb();
  return db.assets.where('templateId').equals(templateId).toArray();
}

export async function deleteAsset(assetId: string): Promise<void> {
  const db = getDb();
  const existing = urlCache.get(assetId);
  if (existing) {
    URL.revokeObjectURL(existing);
    urlCache.delete(assetId);
  }
  await db.assets.delete(assetId);
}

export async function deleteAssetsByTemplate(templateId: string): Promise<void> {
  const db = getDb();
  const assets = await db.assets.where('templateId').equals(templateId).toArray();
  for (const a of assets) {
    const existing = urlCache.get(a.id);
    if (existing) {
      URL.revokeObjectURL(existing);
      urlCache.delete(a.id);
    }
  }
  await db.assets.where('templateId').equals(templateId).delete();
}

export async function getAssetObjectUrl(assetId: string): Promise<string | null> {
  const cached = urlCache.get(assetId);
  if (cached) return cached;
  const asset = await getAsset(assetId);
  if (!asset) return null;
  const url = URL.createObjectURL(asset.blob);
  urlCache.set(assetId, url);
  return url;
}

export function revokeCachedAssetUrl(assetId: string): void {
  const url = urlCache.get(assetId);
  if (url) {
    URL.revokeObjectURL(url);
    urlCache.delete(assetId);
  }
}

export function revokeAllCachedAssetUrls(): void {
  for (const url of urlCache.values()) {
    URL.revokeObjectURL(url);
  }
  urlCache.clear();
}
