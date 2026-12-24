import { TEMPLATE_SCHEMA_VERSION, type StoredAsset, type TemplateDocument } from '../../types/template';
import { getAssetsByIds, saveAsset } from '../storage/assetRepo';
import { collectTemplateAssetIds, saveTemplate } from '../storage/templateRepo';
import { isUnsafeZipPath } from '../validation/files';
import { createId } from './defaults';
import { migrateTemplate, portableManifestSchema } from './schema';

const MAX_ARCHIVE_SIZE_BYTES = 100 * 1024 * 1024; // 100 MB compressed
const MAX_DECOMPRESSED_BYTES = 250 * 1024 * 1024; // 250 MB decompressed
const MAX_ASSET_COUNT = 200;

export function sanitizeExportBaseName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 80);
  return cleaned || 'template';
}

function extensionFromMime(mimeType: string, fallback = 'bin'): string {
  if (mimeType.includes('png')) return 'png';
  if (mimeType.includes('jpeg') || mimeType.includes('jpg')) return 'jpg';
  if (mimeType.includes('webp')) return 'webp';
  if (mimeType.includes('pdf')) return 'pdf';
  if (mimeType.includes('svg')) return 'svg';
  return fallback;
}

export async function exportTemplateArchive(template: TemplateDocument): Promise<{ blob: Blob; filename: string }> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();

  const assetIds = collectTemplateAssetIds(template);
  const assetsMap = await getAssetsByIds(assetIds);
  const manifestAssets: Array<{
    id: string;
    path: string;
    kind: StoredAsset['kind'];
    name: string;
    mimeType: string;
    size: number;
    width?: number;
    height?: number;
    pageCount?: number;
  }> = [];

  let thumbnailPath: string | undefined;

  for (const [id, asset] of assetsMap.entries()) {
    const ext = extensionFromMime(asset.mimeType);
    const isThumb = id === template.thumbnailAssetId || asset.kind === 'thumbnail';
    const path = isThumb ? `thumbnail.${ext}` : `assets/${sanitizeExportBaseName(id)}.${ext}`;
    if (isThumb) thumbnailPath = path;
    zip.file(path, asset.blob);
    manifestAssets.push({
      id,
      path,
      kind: asset.kind,
      name: asset.name,
      mimeType: asset.mimeType,
      size: asset.size,
      width: asset.width,
      height: asset.height,
      pageCount: asset.pageCount,
    });
  }

  const manifest = {
    format: 'templateflow' as const,
    formatVersion: 1,
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    templateName: template.name,
    includesRecipientData: false as const,
    assets: manifestAssets,
    thumbnailPath,
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('template.json', JSON.stringify(template, null, 2));

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const filename = `${sanitizeExportBaseName(template.name)}.templateflow`;
  return { blob, filename };
}

export async function importTemplateArchive(file: File | Blob): Promise<TemplateDocument> {
  if (file.size === 0) {
    throw new Error('The template file is empty.');
  }
  if (file.size > MAX_ARCHIVE_SIZE_BYTES) {
    throw new Error('The template archive exceeds the 100 MB maximum allowed size.');
  }

  const { default: JSZip } = await import('jszip');
  let zip: import('jszip');
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new Error('This file is not a valid .templateflow archive (corrupted or unsupported ZIP format).');
  }

  const entryNames = Object.keys(zip.files);
  if (entryNames.length > MAX_ASSET_COUNT + 10) {
    throw new Error('The archive contains too many files.');
  }

  for (const name of entryNames) {
    if (isUnsafeZipPath(name)) {
      throw new Error(`Unsafe file path detected inside archive: "${name}". Import cancelled.`);
    }
  }

  const manifestEntry = zip.file('manifest.json');
  const templateEntry = zip.file('template.json');
  if (!manifestEntry || !templateEntry) {
    throw new Error('Invalid .templateflow archive: missing manifest.json or template.json.');
  }

  let manifestJson: unknown;
  let templateJson: unknown;
  try {
    manifestJson = JSON.parse(await manifestEntry.async('text'));
    templateJson = JSON.parse(await templateEntry.async('text'));
  } catch {
    throw new Error('Invalid .templateflow archive: manifest or template JSON could not be parsed.');
  }

  const manifestParsed = portableManifestSchema.safeParse(manifestJson);
  if (!manifestParsed.success) {
    const issue = manifestParsed.error.issues[0];
    throw new Error(`Invalid template manifest at "${issue?.path.join('.') || 'root'}": ${issue?.message ?? 'invalid'}.`);
  }

  const manifest = manifestParsed.data;
  if (manifest.assets.length > MAX_ASSET_COUNT) {
    throw new Error(`Template archive declares too many assets (${manifest.assets.length}).`);
  }

  const validatedTemplate = migrateTemplate(templateJson);

  // Verify decompressed total size and extract assets safely
  let totalDecompressed = 0;
  const newTemplateId = createId('tpl');
  const assetIdMap = new Map<string, string>();
  const pendingAssets: Array<{
    newId: string;
    oldMeta: (typeof manifest.assets)[number];
    blob: Blob;
  }> = [];

  for (const assetMeta of manifest.assets) {
    if (isUnsafeZipPath(assetMeta.path)) {
      throw new Error(`Unsafe asset path "${assetMeta.path}" in manifest.`);
    }
    const zipEntry = zip.file(assetMeta.path);
    if (!zipEntry) {
      throw new Error(`Missing referenced asset in archive: "${assetMeta.path}".`);
    }
    const uint8 = await zipEntry.async('uint8array');
    totalDecompressed += uint8.byteLength;
    if (totalDecompressed > MAX_DECOMPRESSED_BYTES) {
      throw new Error('Decompressed template archive exceeds the 250 MB safety limit.');
    }
    // Reject executable/script mime types
    if (/javascript|html|php|shell|exe/i.test(assetMeta.mimeType)) {
      throw new Error(`Unsupported asset MIME type "${assetMeta.mimeType}".`);
    }
    const safeMime = assetMeta.mimeType || 'application/octet-stream';
    const blob = new Blob([uint8 as BlobPart], { type: safeMime });
    const newAssetId = createId('asset');
    assetIdMap.set(assetMeta.id, newAssetId);
    pendingAssets.push({ newId: newAssetId, oldMeta: assetMeta, blob });
  }

  // Persist assets
  for (const item of pendingAssets) {
    await saveAsset({
      id: item.newId,
      templateId: newTemplateId,
      kind: item.oldMeta.kind,
      name: item.oldMeta.name,
      mimeType: item.oldMeta.mimeType,
      blob: item.blob,
      width: item.oldMeta.width,
      height: item.oldMeta.height,
      pageCount: item.oldMeta.pageCount,
    });
  }

  // Remap asset references cleanly
  const now = new Date().toISOString();
  const imported: TemplateDocument = {
    ...validatedTemplate,
    id: newTemplateId,
    createdAt: now,
    updatedAt: now,
    isDemo: false,
    thumbnailAssetId: validatedTemplate.thumbnailAssetId
      ? assetIdMap.get(validatedTemplate.thumbnailAssetId)
      : undefined,
    pages: validatedTemplate.pages.map((page) => ({
      ...page,
      id: createId('page'),
      background: {
        ...page.background,
        assetId: page.background.assetId ? assetIdMap.get(page.background.assetId) : undefined,
      },
      elements: page.elements.map((el) => ({
        ...el,
        id: createId('el'),
        assetId: el.assetId ? assetIdMap.get(el.assetId) : undefined,
      })),
    })),
  };

  return saveTemplate(imported);
}
