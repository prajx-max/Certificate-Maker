import type { AppSettings, GenerationHistoryEntry, SavedBatch } from '../../types/template';
import { createId, DEFAULT_APP_SETTINGS } from '../templates/defaults';
import { getDb } from './db';

export async function getSettings(): Promise<AppSettings> {
  try {
    const db = getDb();
    const stored = await db.settings.get('app');
    if (!stored) return { ...DEFAULT_APP_SETTINGS };
    return { ...DEFAULT_APP_SETTINGS, ...stored, id: 'app' };
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
}

export async function saveSettings(partial: Partial<Omit<AppSettings, 'id'>>): Promise<AppSettings> {
  const db = getDb();
  const current = await getSettings();
  const next: AppSettings = { ...current, ...partial, id: 'app' };
  await db.settings.put(next);
  return next;
}

export async function listHistory(limit = 20): Promise<GenerationHistoryEntry[]> {
  try {
    const db = getDb();
    const entries = await db.history.orderBy('createdAt').reverse().limit(limit).toArray();
    return entries;
  } catch {
    return [];
  }
}

export async function addHistoryEntry(
  entry: Omit<GenerationHistoryEntry, 'id' | 'createdAt'>,
): Promise<GenerationHistoryEntry | null> {
  const settings = await getSettings();
  if (!settings.saveHistory) return null;
  const db = getDb();
  const record: GenerationHistoryEntry = {
    ...entry,
    id: createId('hist'),
    createdAt: new Date().toISOString(),
  };
  await db.history.put(record);
  // Trim old entries
  const all = await db.history.orderBy('createdAt').reverse().toArray();
  if (all.length > settings.maxHistoryEntries) {
    const toDelete = all.slice(settings.maxHistoryEntries).map((e) => e.id);
    await db.history.bulkDelete(toDelete);
  }
  return record;
}

export async function clearHistory(): Promise<void> {
  const db = getDb();
  await db.history.clear();
}

export async function saveBatchLocally(batch: Omit<SavedBatch, 'id' | 'createdAt'>): Promise<SavedBatch> {
  const db = getDb();
  const record: SavedBatch = {
    ...batch,
    id: createId('batch'),
    createdAt: new Date().toISOString(),
  };
  await db.savedBatches.put(record);
  return record;
}

export async function listSavedBatches(templateId?: string): Promise<SavedBatch[]> {
  const db = getDb();
  if (templateId) {
    return db.savedBatches.where('templateId').equals(templateId).reverse().sortBy('createdAt');
  }
  return db.savedBatches.orderBy('createdAt').reverse().toArray();
}

export async function deleteSavedBatch(batchId: string): Promise<void> {
  const db = getDb();
  await db.savedBatches.delete(batchId);
}
