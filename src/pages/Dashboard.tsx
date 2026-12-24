import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Copy,
  Download,
  FileText,
  FolderOpen,
  Grid2x2,
  HardDrive,
  History,
  List,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  DocumentType,
  GenerationHistoryEntry,
  TemplateDocument,
  Unit,
} from '../types/template';
import { AppHeader } from '../components/layout/AppHeader';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  Modal,
  ProgressBar,
  Select,
} from '../components/ui';
import { CreateTemplateWizardModal } from '../components/dashboard/CreateTemplateWizardModal';
import {
  deleteTemplate,
  duplicateTemplate,
  listTemplates,
  renameTemplate,
} from '../lib/storage/templateRepo';
import { estimateStorageUsage } from '../lib/storage/db';
import { getSettings, listHistory } from '../lib/storage/settingsRepo';
import { exportTemplateArchive, importTemplateArchive } from '../lib/templates/portable';
import { triggerBlobDownload } from '../lib/export/batchExport';
import { DOCUMENT_TYPES } from '../lib/templates/presets';
import { formatDimensions } from '../lib/units/convert';
import { formatBytes } from '../lib/validation/files';
import { useAssetUrl } from '../hooks/useObjectUrl';
import { useToast } from '../app/ToastContext';
import { createDemoCertificateTemplate, createDemoStudentIdTemplate } from '../lib/demo/demoData';

function TemplateThumbnail({ template }: { template: TemplateDocument }) {
  const thumbUrl = useAssetUrl(template.thumbnailAssetId);
  const bgUrl = useAssetUrl(
    !template.thumbnailAssetId && template.pages[0]?.background.kind === 'image'
      ? template.pages[0]?.background.assetId
      : undefined,
  );
  const src = thumbUrl || bgUrl;
  const aspect = template.physical.widthMm / template.physical.heightMm;

  return (
    <div className="flex h-36 w-full items-center justify-center overflow-hidden rounded-xl bg-slate-100 p-3 dark:bg-slate-800/70">
      {src ? (
        <img
          src={src}
          alt={template.name}
          className="max-h-full max-w-full rounded-md object-contain shadow-sm ring-1 ring-slate-900/10 dark:ring-white/10"
        />
      ) : (
        <div
          className="flex items-center justify-center rounded-md border border-slate-300 bg-white text-[10px] font-medium text-slate-400 shadow-sm dark:border-slate-600 dark:bg-slate-900"
          style={{
            aspectRatio: `${aspect}`,
            maxHeight: '100%',
            maxWidth: '100%',
            width: aspect >= 1 ? '85%' : 'auto',
            height: aspect < 1 ? '90%' : 'auto',
          }}
        >
          <FileText className="h-5 w-5 opacity-50" />
        </div>
      )}
    </div>
  );
}

function docTypeLabel(type: DocumentType): string {
  return DOCUMENT_TYPES.find((d) => d.id === type)?.label ?? 'Custom';
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return iso;
  }
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { notify } = useToast();

  const [templates, setTemplates] = useState<TemplateDocument[]>([]);
  const [history, setHistory] = useState<GenerationHistoryEntry[]>([]);
  const [saveHistoryEnabled, setSaveHistoryEnabled] = useState(true);
  const [defaultUnit, setDefaultUnit] = useState<Unit>('mm');
  const [defaultDpi, setDefaultDpi] = useState(300);
  const [loading, setLoading] = useState(true);
  const [storage, setStorage] = useState<{ supported: boolean; usage: number; quota: number; percent: number }>({
    supported: false,
    usage: 0,
    quota: 0,
    percent: 0,
  });

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [wizardOpen, setWizardOpen] = useState(searchParams.get('create') === '1');
  const [importing, setImporting] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);

  const [renameTarget, setRenameTarget] = useState<TemplateDocument | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<TemplateDocument | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [tpls, settings, hist, est] = await Promise.all([
        listTemplates(),
        getSettings(),
        listHistory(10),
        estimateStorageUsage(),
      ]);
      setTemplates(tpls);
      setDefaultUnit(settings.defaultUnit);
      setDefaultDpi(settings.defaultDpi);
      setSaveHistoryEnabled(settings.saveHistory);
      setHistory(settings.saveHistory ? hist : []);
      setStorage(est);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not read local IndexedDB storage.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  useEffect(() => {
    if (searchParams.get('create') === '1') {
      setWizardOpen(true);
      searchParams.delete('create');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return templates.filter((t) => {
      if (typeFilter !== 'all' && t.documentType !== typeFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        docTypeLabel(t.documentType).toLowerCase().includes(q)
      );
    });
  }, [templates, query, typeFilter]);

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    try {
      const imported = await importTemplateArchive(file);
      notify(`Imported "${imported.name}".`, 'success');
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to import template file.', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleExport = async (tpl: TemplateDocument) => {
    try {
      const { blob, filename } = await exportTemplateArchive(tpl);
      triggerBlobDownload(blob, filename);
      notify(`Exported "${filename}".`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to export template.', 'error');
    }
  };

  const handleDuplicate = async (tpl: TemplateDocument) => {
    try {
      await duplicateTemplate(tpl.id);
      notify(`Duplicated "${tpl.name}".`, 'success');
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to duplicate template.', 'error');
    }
  };

  const handleConfirmRename = async () => {
    if (!renameTarget || !renameValue.trim()) return;
    try {
      await renameTemplate(renameTarget.id, renameValue.trim());
      setRenameTarget(null);
      notify('Template renamed.', 'success');
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Rename failed.', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteTemplate(deleteTarget.id);
      setDeleteTarget(null);
      notify('Template deleted from local storage.', 'success');
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  const handleLoadDemo = async () => {
    setLoadingDemo(true);
    try {
      await createDemoCertificateTemplate();
      await createDemoStudentIdTemplate();
      notify('Added fictional demo certificate & two-sided student ID templates.', 'success');
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to create demo templates.', 'error');
    } finally {
      setLoadingDemo(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <AppHeader />

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {/* Header Bar */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
              Your Templates
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Saved locally in this browser via IndexedDB. Export a <code className="font-mono">.templateflow</code> backup anytime.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="cursor-pointer">
              <span className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                <Upload className="h-4 w-4" />
                {importing ? 'Importing…' : 'Import Template'}
              </span>
              <input
                type="file"
                accept=".templateflow,.zip"
                className="sr-only"
                onChange={handleImportFile}
                disabled={importing}
                data-testid="import-template-input"
              />
            </label>
            <Button variant="primary" onClick={() => setWizardOpen(true)}>
              <Plus className="h-4 w-4" />
              Create Template
            </Button>
          </div>
        </div>

        {/* Storage & Filter Row */}
        <div className="mt-6 grid gap-4 lg:grid-cols-12">
          <div className="flex flex-wrap items-center gap-2 lg:col-span-8">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                placeholder="Search saved templates…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="pl-9"
                aria-label="Search templates"
              />
            </div>
            <div className="w-44 shrink-0">
              <Select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                aria-label="Filter by document type"
              >
                <option value="all">All types</option>
                {DOCUMENT_TYPES.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`rounded-md p-1.5 ${viewMode === 'grid' ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white' : 'text-slate-500'}`}
                aria-label="Grid view"
                aria-pressed={viewMode === 'grid'}
              >
                <Grid2x2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`rounded-md p-1.5 ${viewMode === 'list' ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white' : 'text-slate-500'}`}
                aria-label="List view"
                aria-pressed={viewMode === 'list'}
              >
                <List className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Local Storage Indicator */}
          <Card className="flex items-center gap-3 px-3.5 py-2 lg:col-span-4">
            <HardDrive className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-700 dark:text-slate-300">Local storage</span>
                <span className="text-slate-500 dark:text-slate-400">
                  {storage.supported
                    ? `${formatBytes(storage.usage)} / ${formatBytes(storage.quota)}`
                    : 'Quota API unavailable'}
                </span>
              </div>
              {storage.supported && <ProgressBar value={storage.percent} max={100} className="mt-1 h-1.5" />}
            </div>
          </Card>
        </div>

        {/* Templates List/Grid */}
        <section className="mt-6">
          {loading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-60 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<FolderOpen className="h-6 w-6" />}
              title={templates.length === 0 ? 'No templates yet' : 'No matching templates'}
              description={
                templates.length === 0
                  ? 'Upload your own ID card, certificate, or badge design—or load fictional sample templates to explore the workflow.'
                  : 'Try adjusting your search query or document type filter.'
              }
              action={
                templates.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <Button variant="primary" onClick={() => setWizardOpen(true)}>
                      <Plus className="h-4 w-4" />
                      Create Template
                    </Button>
                    <Button variant="outline" onClick={handleLoadDemo} loading={loadingDemo}>
                      <Sparkles className="h-4 w-4 text-brand-600" />
                      Load Fictional Demo Templates
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setQuery('');
                      setTypeFilter('all');
                    }}
                  >
                    Clear filters
                  </Button>
                )
              }
            />
          ) : viewMode === 'grid' ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((tpl) => (
                <Card key={tpl.id} className="flex flex-col overflow-hidden p-3.5 transition-shadow hover:shadow-md">
                  <Link to={`/editor/${tpl.id}`} className="block">
                    <TemplateThumbnail template={tpl} />
                  </Link>
                  <div className="mt-3 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        to={`/editor/${tpl.id}`}
                        className="block truncate text-sm font-semibold text-slate-900 hover:text-brand-600 dark:text-slate-100 dark:hover:text-brand-400"
                      >
                        {tpl.name}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <Badge variant={tpl.isDemo ? 'brand' : 'default'}>
                          {tpl.isDemo ? 'Demo' : docTypeLabel(tpl.documentType)}
                        </Badge>
                        <span>
                          {formatDimensions(tpl.dimensions.width, tpl.dimensions.height, tpl.dimensions.unit)}
                        </span>
                        {tpl.pages.length > 1 && <span>• {tpl.pages.length} sides/pages</span>}
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400">
                        Updated {formatDate(tpl.updatedAt)}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-1 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                    <div className="flex items-center gap-1.5">
                      <Link to={`/editor/${tpl.id}`}>
                        <Button variant="secondary" size="xs">
                          Edit
                        </Button>
                      </Link>
                      <Link to={`/generate/${tpl.id}`}>
                        <Button variant="primary" size="xs">
                          <Play className="h-3 w-3" />
                          Generate
                        </Button>
                      </Link>
                    </div>
                    <div className="flex items-center gap-0.5">
                      <Button
                        variant="ghost"
                        size="xs"
                        className="h-7 w-7 p-0"
                        title="Rename"
                        aria-label={`Rename ${tpl.name}`}
                        onClick={() => {
                          setRenameTarget(tpl);
                          setRenameValue(tpl.name);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        className="h-7 w-7 p-0"
                        title="Duplicate"
                        aria-label={`Duplicate ${tpl.name}`}
                        onClick={() => void handleDuplicate(tpl)}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        className="h-7 w-7 p-0"
                        title="Export .templateflow"
                        aria-label={`Export ${tpl.name}`}
                        onClick={() => void handleExport(tpl)}
                      >
                        <Download className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        className="h-7 w-7 p-0 text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/50"
                        title="Delete"
                        aria-label={`Delete ${tpl.name}`}
                        onClick={() => setDeleteTarget(tpl)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          ) : (
            <Card className="divide-y divide-slate-100 overflow-hidden dark:divide-slate-800">
              {filtered.map((tpl) => (
                <div key={tpl.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Link
                        to={`/editor/${tpl.id}`}
                        className="truncate text-sm font-semibold text-slate-900 hover:text-brand-600 dark:text-slate-100"
                      >
                        {tpl.name}
                      </Link>
                      <Badge variant={tpl.isDemo ? 'brand' : 'default'}>
                        {tpl.isDemo ? 'Demo' : docTypeLabel(tpl.documentType)}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {formatDimensions(tpl.dimensions.width, tpl.dimensions.height, tpl.dimensions.unit)} •{' '}
                      {tpl.pages.length} {tpl.pages.length === 1 ? 'page' : 'pages'} • Modified{' '}
                      {formatDate(tpl.updatedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Link to={`/editor/${tpl.id}`}>
                      <Button variant="secondary" size="sm">Edit</Button>
                    </Link>
                    <Link to={`/generate/${tpl.id}`}>
                      <Button variant="primary" size="sm">Generate</Button>
                    </Link>
                    <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => void handleExport(tpl)} aria-label={`Export ${tpl.name}`}>
                      <Download className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => void handleDuplicate(tpl)} aria-label={`Duplicate ${tpl.name}`}>
                      <Copy className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => { setRenameTarget(tpl); setRenameValue(tpl.name); }} aria-label={`Rename ${tpl.name}`}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-rose-600" onClick={() => setDeleteTarget(tpl)} aria-label={`Delete ${tpl.name}`}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </Card>
          )}
        </section>

        {/* Recent Generation History (only shown if enabled & entries exist) */}
        {saveHistoryEnabled && history.length > 0 && (
          <section className="mt-10">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <History className="h-4 w-4 text-slate-500" />
              Recent Local Generations
            </div>
            <Card className="overflow-x-auto">
              <table className="w-full min-w-[540px] text-left text-xs">
                <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
                  <tr>
                    <th className="px-4 py-2.5">Template</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Format</th>
                    <th className="px-4 py-2.5">DPI</th>
                    <th className="px-4 py-2.5">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {history.map((h) => (
                    <tr key={h.id}>
                      <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                        {h.templateName}
                      </td>
                      <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">
                        {formatDate(h.createdAt)}
                      </td>
                      <td className="px-4 py-2.5 uppercase text-slate-600 dark:text-slate-300">{h.format}</td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{h.dpi}</td>
                      <td className="px-4 py-2.5">
                        <Badge variant={h.failedCount > 0 ? 'warning' : 'success'}>
                          {h.successCount}/{h.recordCount} done
                          {h.failedCount > 0 ? ` (${h.failedCount} failed)` : ''}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </section>
        )}
      </main>

      <CreateTemplateWizardModal
        open={wizardOpen}
        defaultUnit={defaultUnit}
        defaultDpi={defaultDpi}
        onClose={() => setWizardOpen(false)}
        onCreated={(tpl) => {
          setWizardOpen(false);
          navigate(`/editor/${tpl.id}`);
        }}
      />

      <Modal
        open={renameTarget !== null}
        onClose={() => setRenameTarget(null)}
        title="Rename Template"
        maxWidth="max-w-md"
        footer={
          <>
            <Button variant="outline" onClick={() => setRenameTarget(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleConfirmRename()} disabled={!renameValue.trim()}>
              Save Name
            </Button>
          </>
        }
      >
        <Input
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void handleConfirmRename();
          }}
          autoFocus
        />
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Template"
        message={`Delete "${deleteTarget?.name ?? ''}" and its embedded background images from this browser's local storage? Export a .templateflow backup first if you want to keep a copy.`}
        confirmLabel="Delete"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
