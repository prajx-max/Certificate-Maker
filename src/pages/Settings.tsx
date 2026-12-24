import { useEffect, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Download,
  HardDrive,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AppSettings, Unit } from '../types/template';
import { AppHeader } from '../components/layout/AppHeader';
import {
  Button,
  Card,
  ConfirmDialog,
  Input,
  Label,
  ProgressBar,
  Select,
  Toggle,
} from '../components/ui';
import { useTheme } from '../app/ThemeContext';
import { useToast } from '../app/ToastContext';
import { DEFAULT_APP_SETTINGS } from '../lib/templates/defaults';
import { clearHistory, getSettings, saveSettings } from '../lib/storage/settingsRepo';
import { clearAllLocalData, estimateStorageUsage } from '../lib/storage/db';
import { listTemplates } from '../lib/storage/templateRepo';
import { exportTemplateArchive, importTemplateArchive } from '../lib/templates/portable';
import { triggerBlobDownload } from '../lib/export/batchExport';
import { formatBytes } from '../lib/validation/files';

export default function Settings() {
  const { theme, setTheme } = useTheme();
  const { notify } = useToast();

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [templateCount, setTemplateCount] = useState(0);
  const [storage, setStorage] = useState({ supported: false, usage: 0, quota: 0, percent: 0 });
  const [saving, setSaving] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [backingUp, setBackingUp] = useState(false);

  const load = async () => {
    const [s, tpls, est] = await Promise.all([
      getSettings(),
      listTemplates(),
      estimateStorageUsage(),
    ]);
    setSettings(s);
    setTemplateCount(tpls.length);
    setStorage(est);
  };

  useEffect(() => {
    void load();
  }, []);

  const update = async (partial: Partial<Omit<AppSettings, 'id'>>) => {
    setSaving(true);
    try {
      const next = await saveSettings(partial);
      setSettings(next);
      notify('Settings saved locally.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleBackupAll = async () => {
    setBackingUp(true);
    try {
      const tpls = await listTemplates();
      if (tpls.length === 0) {
        notify('No saved templates to back up.', 'info');
        return;
      }
      if (tpls.length === 1) {
        const { blob, filename } = await exportTemplateArchive(tpls[0]);
        triggerBlobDownload(blob, filename);
      } else {
        const { default: JSZip } = await import('jszip');
        const zip = new JSZip();
        for (const tpl of tpls) {
          const { blob, filename } = await exportTemplateArchive(tpl);
          zip.file(filename, blob);
        }
        const out = await zip.generateAsync({ type: 'blob' });
        triggerBlobDownload(out, `templateflow-backup-${new Date().toISOString().slice(0, 10)}.zip`);
      }
      notify(`Backed up ${tpls.length} template(s).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Backup failed.', 'error');
    } finally {
      setBackingUp(false);
    }
  };

  const handleImportBackup = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const tpl = await importTemplateArchive(file);
      notify(`Restored template "${tpl.name}".`, 'success');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not import template backup.', 'error');
    }
  };

  const handleClearAll = async () => {
    try {
      await clearAllLocalData();
      setClearConfirmOpen(false);
      notify('All local TemplateFlow data cleared from this browser.', 'success');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not clear local data.', 'error');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <AppHeader />

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Settings &amp; Local Storage
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Configure defaults, manage browser storage, and back up your templates.
          </p>
        </div>

        {/* Defaults */}
        <Card className="space-y-4 p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Workspace Defaults</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="s-unit">Default Units</Label>
              <Select
                id="s-unit"
                className="mt-1"
                value={settings.defaultUnit}
                disabled={saving}
                onChange={(e) => void update({ defaultUnit: e.target.value as Unit })}
              >
                <option value="mm">Millimeters (mm)</option>
                <option value="in">Inches (in)</option>
                <option value="px">Pixels (px)</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="s-fmt">Default Export Format</Label>
              <Select
                id="s-fmt"
                className="mt-1"
                value={settings.defaultExportFormat}
                disabled={saving}
                onChange={(e) =>
                  void update({ defaultExportFormat: e.target.value as 'pdf' | 'png' | 'jpg' })
                }
              >
                <option value="pdf">PDF (Print-ready)</option>
                <option value="png">PNG (Lossless image)</option>
                <option value="jpg">JPG (Compact image)</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="s-dpi">Default Export DPI</Label>
              <Select
                id="s-dpi"
                className="mt-1"
                value={String(settings.defaultDpi)}
                disabled={saving}
                onChange={(e) => void update({ defaultDpi: Number(e.target.value) })}
              >
                <option value="150">150 DPI (Draft / screen)</option>
                <option value="200">200 DPI (Standard)</option>
                <option value="300">300 DPI (Print quality — default)</option>
                <option value="450">450 DPI (High detail, higher memory)</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="s-theme">Appearance</Label>
              <Select
                id="s-theme"
                className="mt-1"
                value={theme}
                onChange={(e) => setTheme(e.target.value as 'light' | 'dark')}
              >
                <option value="light">Light mode</option>
                <option value="dark">Dark mode</option>
              </Select>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
            <h3 className="mb-3 text-xs font-semibold text-slate-800 dark:text-slate-200">
              Photo &amp; Archive Safety Limits
            </h3>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <Label htmlFor="s-pmax">Max photo size (MB)</Label>
                <Input
                  id="s-pmax"
                  type="number"
                  min={1}
                  max={50}
                  className="mt-1"
                  value={settings.maxPhotoSizeMb}
                  onChange={(e) => setSettings((s) => ({ ...s, maxPhotoSizeMb: Number(e.target.value) || 10 }))}
                  onBlur={() => void update({ maxPhotoSizeMb: Math.max(1, Math.min(50, settings.maxPhotoSizeMb)) })}
                />
              </div>
              <div>
                <Label htmlFor="s-pcount">Max photo count</Label>
                <Input
                  id="s-pcount"
                  type="number"
                  min={50}
                  max={10000}
                  className="mt-1"
                  value={settings.maxPhotoCount}
                  onChange={(e) => setSettings((s) => ({ ...s, maxPhotoCount: Number(e.target.value) || 2000 }))}
                  onBlur={() => void update({ maxPhotoCount: Math.max(50, Math.min(10000, settings.maxPhotoCount)) })}
                />
              </div>
              <div>
                <Label htmlFor="s-zmax">Max photo ZIP (MB)</Label>
                <Input
                  id="s-zmax"
                  type="number"
                  min={20}
                  max={1024}
                  className="mt-1"
                  value={settings.maxZipDecompressedMb}
                  onChange={(e) => setSettings((s) => ({ ...s, maxZipDecompressedMb: Number(e.target.value) || 250 }))}
                  onBlur={() =>
                    void update({ maxZipDecompressedMb: Math.max(20, Math.min(1024, settings.maxZipDecompressedMb)) })
                  }
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Record recent generation history
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Stores only template name, date, format, and counts locally. Never stores recipient records.
              </div>
            </div>
            <div className="flex items-center gap-2">
              {settings.saveHistory && (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={async () => {
                    await clearHistory();
                    notify('Generation history cleared.', 'success');
                  }}
                >
                  Clear history
                </Button>
              )}
              <Toggle
                checked={settings.saveHistory}
                onChange={(v) => void update({ saveHistory: v })}
                label="Record recent generation history"
              />
            </div>
          </div>
        </Card>

        {/* Storage & Backups */}
        <Card className="space-y-4 p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <HardDrive className="h-4 w-4 text-slate-500" />
              Browser Storage &amp; Backups
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {templateCount} template(s) saved
            </span>
          </div>

          {storage.supported ? (
            <div>
              <div className="flex justify-between text-xs text-slate-600 dark:text-slate-300">
                <span>Used: {formatBytes(storage.usage)}</span>
                <span>Estimated quota: {formatBytes(storage.quota)}</span>
              </div>
              <ProgressBar value={storage.percent} max={100} className="mt-1.5" />
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              This browser does not expose exact storage quota estimates.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button variant="outline" onClick={handleBackupAll} loading={backingUp}>
              <Download className="h-4 w-4" />
              Export Template Backup
            </Button>
            <label className="cursor-pointer">
              <span className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                <Upload className="h-4 w-4" />
                Import .templateflow Backup
              </span>
              <input
                type="file"
                accept=".templateflow,.zip"
                className="sr-only"
                onChange={handleImportBackup}
              />
            </label>
            <Button variant="danger" onClick={() => setClearConfirmOpen(true)} className="sm:ml-auto">
              <Trash2 className="h-4 w-4" />
              Clear Local Data
            </Button>
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Browser IndexedDB storage is specific to this device and browser profile, and may be cleared if you wipe browser site data or run low on disk space. Export important templates as <code className="font-mono">.templateflow</code> files.
            </span>
          </div>
        </Card>

        {/* Privacy Notice */}
        <Card className="p-5">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div className="space-y-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Privacy Statement</h2>
              <p>
                Document processing happens 100% locally in your browser. Uploaded designs, spreadsheets, recipient photos, and generated files are never sent to any remote server, analytics service, external font CDN, or third-party API.
              </p>
              <p>
                Recipient spreadsheets and photos remain strictly in temporary memory while you generate a batch unless you explicitly choose to save a batch locally.
              </p>
            </div>
          </div>
        </Card>
      </main>

      <ConfirmDialog
        open={clearConfirmOpen}
        title="Clear All Local Data"
        message="This permanently removes all saved templates, background assets, settings, saved batches, and generation history from this browser. Export backups first if needed."
        confirmLabel="Clear Everything"
        danger
        onCancel={() => setClearConfirmOpen(false)}
        onConfirm={() => void handleClearAll()}
      />
    </div>
  );
}
