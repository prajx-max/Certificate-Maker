import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  GenerationHistoryEntry,
  SavedBatch,
  StoredAsset,
  TemplateDocument,
} from '../../types/template';

class TemplateFlowDB extends Dexie {
  templates!: Table<TemplateDocument, string>;
  assets!: Table<StoredAsset, string>;
  settings!: Table<AppSettings, string>;
  history!: Table<GenerationHistoryEntry, string>;
  savedBatches!: Table<SavedBatch, string>;

  constructor() {
    super('templateflow_db');
    this.version(1).stores({
      templates: 'id, name, documentType, updatedAt, isDemo',
      assets: 'id, templateId, kind, createdAt',
      settings: 'id',
      history: 'id, templateId, createdAt',
      savedBatches: 'id, templateId, createdAt',
    });
  }
}

let dbInstance: TemplateFlowDB | null = null;

export function getDb(): TemplateFlowDB {
  if (!dbInstance) {
    dbInstance = new TemplateFlowDB();
  }
  return dbInstance;
}

export function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    (typeof e.message === 'string' && /quota/i.test(e.message))
  );
}

export async function estimateStorageUsage(): Promise<{
  supported: boolean;
  usage: number;
  quota: number;
  percent: number;
}> {
  if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
    try {
      const est = await navigator.storage.estimate();
      const usage = est.usage ?? 0;
      const quota = est.quota ?? 0;
      const percent = quota > 0 ? Math.min(100, (usage / quota) * 100) : 0;
      return { supported: true, usage, quota, percent };
    } catch {
      return { supported: false, usage: 0, quota: 0, percent: 0 };
    }
  }
  return { supported: false, usage: 0, quota: 0, percent: 0 };
}

export async function clearAllLocalData(): Promise<void> {
  const db = getDb();
  await db.transaction('rw', [db.templates, db.assets, db.settings, db.history, db.savedBatches], async () => {
    await db.templates.clear();
    await db.assets.clear();
    await db.settings.clear();
    await db.history.clear();
    await db.savedBatches.clear();
  });
}
