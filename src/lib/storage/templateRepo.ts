import type { TemplateDocument } from '../../types/template';
import { createId } from '../templates/defaults';
import { getAssetsByIds, saveAsset, deleteAssetsByTemplate, revokeCachedAssetUrl } from './assetRepo';
import { getDb, isQuotaError } from './db';

export function collectTemplateAssetIds(template: TemplateDocument): string[] {
  const ids = new Set<string>();
  if (template.thumbnailAssetId) ids.add(template.thumbnailAssetId);
  for (const page of template.pages) {
    if (page.background.assetId) ids.add(page.background.assetId);
    for (const el of page.elements) {
      if (el.assetId) ids.add(el.assetId);
    }
  }
  return Array.from(ids);
}

export async function listTemplates(): Promise<TemplateDocument[]> {
  const db = getDb();
  return db.templates.orderBy('updatedAt').reverse().toArray();
}

export async function getTemplate(id: string): Promise<TemplateDocument | undefined> {
  const db = getDb();
  return db.templates.get(id);
}

export async function saveTemplate(template: TemplateDocument): Promise<TemplateDocument> {
  const db = getDb();
  const updated: TemplateDocument = {
    ...template,
    updatedAt: new Date().toISOString(),
  };
  try {
    await db.templates.put(updated);
    return updated;
  } catch (err) {
    if (isQuotaError(err)) {
      throw new Error('Browser storage is full. Please delete unused templates or clear old history.');
    }
    throw err;
  }
}

export async function renameTemplate(id: string, name: string): Promise<TemplateDocument | undefined> {
  const tpl = await getTemplate(id);
  if (!tpl) return undefined;
  return saveTemplate({ ...tpl, name: name.trim() || tpl.name });
}

export async function duplicateTemplate(id: string): Promise<TemplateDocument | undefined> {
  const original = await getTemplate(id);
  if (!original) return undefined;

  const newTemplateId = createId('tpl');
  const assetIds = collectTemplateAssetIds(original);
  const assetsMap = await getAssetsByIds(assetIds);
  const assetIdRemap = new Map<string, string>();

  for (const [oldId, asset] of assetsMap.entries()) {
    const newAssetId = createId('asset');
    assetIdRemap.set(oldId, newAssetId);
    await saveAsset({
      id: newAssetId,
      templateId: newTemplateId,
      kind: asset.kind,
      name: asset.name,
      mimeType: asset.mimeType,
      blob: asset.blob,
      width: asset.width,
      height: asset.height,
      pageCount: asset.pageCount,
    });
  }

  const now = new Date().toISOString();
  const copy: TemplateDocument = {
    ...structuredClone(original),
    id: newTemplateId,
    name: `${original.name} (Copy)`,
    createdAt: now,
    updatedAt: now,
    isDemo: false,
    thumbnailAssetId: original.thumbnailAssetId ? assetIdRemap.get(original.thumbnailAssetId) : undefined,
    pages: original.pages.map((page) => ({
      ...structuredClone(page),
      id: createId('page'),
      background: {
        ...structuredClone(page.background),
        assetId: page.background.assetId ? assetIdRemap.get(page.background.assetId) : undefined,
      },
      elements: page.elements.map((el) => ({
        ...structuredClone(el),
        id: createId('el'),
        assetId: el.assetId ? assetIdRemap.get(el.assetId) : undefined,
      })),
    })),
  };

  return saveTemplate(copy);
}

export async function deleteTemplate(id: string): Promise<void> {
  const db = getDb();
  const tpl = await getTemplate(id);
  if (tpl?.thumbnailAssetId) {
    revokeCachedAssetUrl(tpl.thumbnailAssetId);
  }
  await deleteAssetsByTemplate(id);
  await db.savedBatches.where('templateId').equals(id).delete();
  await db.templates.delete(id);
}

export async function updateTemplateThumbnail(templateId: string, blob: Blob, width: number, height: number): Promise<string> {
  const tpl = await getTemplate(templateId);
  if (!tpl) throw new Error('Template not found.');
  const thumbId = tpl.thumbnailAssetId ?? createId('thumb');
  await saveAsset({
    id: thumbId,
    templateId,
    kind: 'thumbnail',
    name: 'thumbnail.jpg',
    mimeType: blob.type || 'image/jpeg',
    blob,
    width,
    height,
  });
  await saveTemplate({ ...tpl, thumbnailAssetId: thumbId });
  return thumbId;
}
