import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type Konva from 'konva';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Circle,
  Eye,
  EyeOff,
  Grid2x2,
  ImagePlus,
  Layers,
  Loader2,
  Lock,
  Magnet,
  Maximize2,
  Minus,
  PanelLeft,
  PanelRight,
  Play,
  Plus,
  QrCode,
  Redo2,
  Save,
  Square,
  Trash2,
  Type,
  Undo2,
  Unlock,
} from 'lucide-react';
import type { TemplateDocument, TemplateElement } from '../types/template';
import { useToast } from '../app/ToastContext';
import { useUndoRedo } from '../hooks/useUndoRedo';
import { useAutosave } from '../hooks/useAutosave';
import { useBeforeUnload } from '../hooks/useBeforeUnload';
import { getAsset, saveAsset } from '../lib/storage/assetRepo';
import { getTemplate, saveTemplate, updateTemplateThumbnail } from '../lib/storage/templateRepo';
import { createBlankPage, createElement, createId } from '../lib/templates/defaults';
import { renderPdfPageToBlob } from '../lib/rendering/pdfBackground';
import { renderPageToBlob, type DrawableImage } from '../lib/rendering/canvasRender';
import { renderQrToCanvas } from '../lib/qr/generate';
import { readImageDimensions, validateBackgroundFile, validateImageFile } from '../lib/validation/files';
import { CanvasStage } from '../components/editor/CanvasStage';
import { RightPropertiesPanel } from '../components/editor/RightPropertiesPanel';
import { PreviewQuickModal } from '../components/editor/PreviewQuickModal';
import { Button, cn } from '../components/ui';

async function generateAndPersistThumbnail(tpl: TemplateDocument): Promise<void> {
  const page = tpl.pages[0];
  if (!page) return;
  try {
    let bgImg: DrawableImage | null = null;
    if (page.background.kind === 'image' && page.background.assetId) {
      const a = await getAsset(page.background.assetId);
      if (a) bgImg = await createImageBitmap(a.blob);
    } else if (page.background.kind === 'pdf' && page.background.assetId) {
      const a = await getAsset(page.background.assetId);
      if (a) {
        const rendered = await renderPdfPageToBlob(a.blob, page.background.pdfPageIndex ?? 0, 72);
        bgImg = await createImageBitmap(rendered.blob);
      }
    }
    const staticImages = new Map<string, DrawableImage>();
    for (const el of page.elements) {
      if (el.type === 'image' && el.mode === 'static' && el.assetId) {
        const a = await getAsset(el.assetId);
        if (a) staticImages.set(el.assetId, await createImageBitmap(a.blob));
      }
    }
    const thumbDpi = Math.max(24, Math.min(72, Math.round(420 / (tpl.physical.widthMm / 25.4))));
    const res = await renderPageToBlob(
      {
        page,
        pageIndex: 0,
        physical: tpl.physical,
        canonical: tpl.canonical,
        values: {},
        mode: 'editor',
        dpi: thumbDpi,
        backgroundImage: bgImg,
        staticImages,
        photoImage: null,
        renderQr: async (c, s, o) => renderQrToCanvas(c, s, o),
      },
      'jpg',
      0.8,
    );
    await updateTemplateThumbnail(tpl.id, res.blob, res.width, res.height);
    if (bgImg && 'close' in bgImg) bgImg.close();
    for (const img of staticImages.values()) {
      if ('close' in img) img.close();
    }
  } catch {
    // Non-fatal thumbnail error
  }
}

export default function TemplateEditor() {
  const { templateId } = useParams<{ templateId: string }>();
  const navigate = useNavigate();
  const { notify } = useToast();

  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [showGrid, setShowGrid] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [showLeftPanel, setShowLeftPanel] = useState(true);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [clipboard, setClipboard] = useState<TemplateElement | null>(null);

  const stageRef = useRef<Konva.Stage | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const history = useUndoRedo<TemplateDocument | null>(null, 60);
  const template = history.state;

  const persistTemplate = useCallback(async (doc: TemplateDocument) => {
    await saveTemplate(doc);
  }, []);

  const autosave = useAutosave<TemplateDocument>(template, persistTemplate, 1200);
  useBeforeUnload(autosave.status === 'dirty' || autosave.status === 'saving', 'You have unsaved template changes.');

  const fitToScreen = useCallback((doc: TemplateDocument | null) => {
    if (!doc || !viewportRef.current) return;
    const rect = viewportRef.current.getBoundingClientRect();
    const availW = Math.max(200, rect.width - 64);
    const availH = Math.max(200, rect.height - 64);
    const scale = Math.min(availW / doc.canonical.width, availH / doc.canonical.height, 2.5);
    setZoom(Math.max(0.2, Math.round(scale * 100) / 100));
  }, []);

  useEffect(() => {
    if (!templateId) return;
    let active = true;
    setLoading(true);
    getTemplate(templateId)
      .then((doc) => {
        if (!active) return;
        if (!doc) {
          setNotFound(true);
          return;
        }
        history.reset(doc);
        autosave.markBaseline(doc);
        setPageIndex(0);
        setSelectedId(null);
        setTimeout(() => fitToScreen(doc), 50);
      })
      .catch((err) => {
        if (active) notify(err instanceof Error ? err.message : 'Failed to load template.', 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [templateId]);

  const currentPage = template ? (template.pages[pageIndex] ?? template.pages[0]) : null;
  const selectedElement =
    currentPage && selectedId ? (currentPage.elements.find((e) => e.id === selectedId) ?? null) : null;

  const updateCurrentPage = useCallback(
    (
      updater: (page: TemplateDocument['pages'][number]) => TemplateDocument['pages'][number],
      options?: { skipHistory?: boolean },
    ) => {
      history.set((prev) => {
        if (!prev) return prev;
        const safeIdx = Math.min(pageIndex, prev.pages.length - 1);
        const pages = prev.pages.map((p, idx) => (idx === safeIdx ? updater(p) : p));
        return { ...prev, pages };
      }, options);
    },
    [history, pageIndex],
  );

  const handleElementChange = useCallback(
    (
      id: string,
      patch: Partial<TemplateElement> | ((el: TemplateElement) => TemplateElement),
      options?: { skipHistory?: boolean },
    ) => {
      updateCurrentPage(
        (page) => ({
          ...page,
          elements: page.elements.map((el) => {
            if (el.id !== id) return el;
            return typeof patch === 'function' ? patch(el) : { ...el, ...patch };
          }),
        }),
        options,
      );
    },
    [updateCurrentPage],
  );

  const addElement = useCallback(
    (
      type: TemplateElement['type'],
      mode: 'static' | 'dynamic',
      extra?: Parameters<typeof createElement>[5],
    ) => {
      if (!template || !currentPage) return;
      const maxZ = currentPage.elements.reduce((m, e) => Math.max(m, e.zIndex), 0);
      const el = createElement(
        type,
        mode,
        template.canonical.width,
        template.canonical.height,
        maxZ + 1,
        extra,
      );
      updateCurrentPage((page) => ({ ...page, elements: [...page.elements, el] }));
      setSelectedId(el.id);
    },
    [template, currentPage, updateCurrentPage],
  );

  const handleUploadStaticImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !template) return;
    const check = validateImageFile(file, 15);
    if (!check.ok) {
      notify(check.error, 'error');
      return;
    }
    try {
      const dims = await readImageDimensions(file);
      const asset = await saveAsset({
        templateId: template.id,
        kind: 'static_image',
        name: file.name,
        mimeType: file.type || 'image/png',
        blob: file,
        width: dims.width,
        height: dims.height,
      });
      addElement('image', 'static', { name: file.name.replace(/\.[^.]+$/, ''), assetId: asset.id });
      notify('Logo / image added.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to upload image.', 'error');
    }
  };

  const handleReplaceBackground = async (file: File) => {
    if (!template) return;
    const check = validateBackgroundFile(file);
    if (!check.ok) {
      notify(check.error, 'error');
      return;
    }
    try {
      if (check.kind === 'image') {
        const dims = await readImageDimensions(file);
        const asset = await saveAsset({
          templateId: template.id,
          kind: 'background_image',
          name: file.name,
          mimeType: file.type || 'image/png',
          blob: file,
          width: dims.width,
          height: dims.height,
        });
        updateCurrentPage((p) => ({
          ...p,
          background: {
            ...p.background,
            kind: 'image',
            assetId: asset.id,
            originalWidth: dims.width,
            originalHeight: dims.height,
            mimeType: asset.mimeType,
          },
        }));
      } else {
        const asset = await saveAsset({
          templateId: template.id,
          kind: 'background_pdf',
          name: file.name,
          mimeType: 'application/pdf',
          blob: file,
        });
        updateCurrentPage((p) => ({
          ...p,
          background: {
            ...p.background,
            kind: 'pdf',
            assetId: asset.id,
            pdfPageIndex: 0,
            mimeType: 'application/pdf',
          },
        }));
      }
      notify('Background updated.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update background.', 'error');
    }
  };

  const handleDeleteElement = useCallback(
    (id: string) => {
      updateCurrentPage((page) => ({
        ...page,
        elements: page.elements.filter((e) => e.id !== id),
      }));
      setSelectedId((prev) => (prev === id ? null : prev));
    },
    [updateCurrentPage],
  );

  const handleDuplicateElement = useCallback(
    (id: string) => {
      if (!currentPage) return;
      const orig = currentPage.elements.find((e) => e.id === id);
      if (!orig) return;
      const maxZ = currentPage.elements.reduce((m, e) => Math.max(m, e.zIndex), 0);
      const copy: TemplateElement = {
        ...structuredClone(orig),
        id: createId('el'),
        name: `${orig.name} Copy`,
        x: orig.x + 14,
        y: orig.y + 14,
        zIndex: maxZ + 1,
        locked: false,
      };
      updateCurrentPage((page) => ({ ...page, elements: [...page.elements, copy] }));
      setSelectedId(copy.id);
    },
    [currentPage, updateCurrentPage],
  );

  const handleReorderElement = useCallback(
    (id: string, action: 'front' | 'back' | 'forward' | 'backward') => {
      updateCurrentPage((page) => {
        const sorted = [...page.elements].sort((a, b) => a.zIndex - b.zIndex);
        const idx = sorted.findIndex((e) => e.id === id);
        if (idx < 0) return page;
        const [item] = sorted.splice(idx, 1);
        if (action === 'front') sorted.push(item);
        else if (action === 'back') sorted.unshift(item);
        else if (action === 'forward') sorted.splice(Math.min(sorted.length, idx + 1), 0, item);
        else if (action === 'backward') sorted.splice(Math.max(0, idx - 1), 0, item);
        return {
          ...page,
          elements: sorted.map((el, i) => ({ ...el, zIndex: i + 1 })),
        };
      });
    },
    [updateCurrentPage],
  );

  const handleSaveNow = useCallback(async () => {
    if (!template) return;
    await autosave.saveNow();
    void generateAndPersistThumbnail(template);
    notify('Template saved locally.', 'success');
  }, [template, autosave, notify]);

  const handleAddPage = () => {
    if (!template) return;
    const label =
      template.pages.length === 1 &&
      (template.documentType === 'student_id' ||
        template.documentType === 'employee_id' ||
        template.documentType === 'membership_card')
        ? 'Back'
        : `Page ${template.pages.length + 1}`;
    const newPage = createBlankPage(label);
    history.set((prev) => (prev ? { ...prev, pages: [...prev.pages, newPage] } : prev));
    setPageIndex(template.pages.length);
    setSelectedId(null);
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSaveNow();
        return;
      }

      if (isEditingText) return;

      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        history.undo();
        return;
      }
      if (mod && ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y')) {
        e.preventDefault();
        history.redo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'c' && selectedElement) {
        e.preventDefault();
        setClipboard(structuredClone(selectedElement));
        return;
      }
      if (mod && e.key.toLowerCase() === 'v' && clipboard && currentPage) {
        e.preventDefault();
        const maxZ = currentPage.elements.reduce((m, el) => Math.max(m, el.zIndex), 0);
        const pasted: TemplateElement = {
          ...structuredClone(clipboard),
          id: createId('el'),
          x: clipboard.x + 16,
          y: clipboard.y + 16,
          zIndex: maxZ + 1,
          locked: false,
        };
        updateCurrentPage((p) => ({ ...p, elements: [...p.elements, pasted] }));
        setSelectedId(pasted.id);
        return;
      }
      if (mod && e.key.toLowerCase() === 'd' && selectedElement) {
        e.preventDefault();
        handleDuplicateElement(selectedElement.id);
        return;
      }

      if (!selectedElement || selectedElement.locked) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteElement(selectedElement.id);
        return;
      }

      const step = e.shiftKey ? 10 : 1;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleElementChange(selectedElement.id, { x: selectedElement.x - step });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleElementChange(selectedElement.id, { x: selectedElement.x + step });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleElementChange(selectedElement.id, { y: selectedElement.y - step });
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleElementChange(selectedElement.id, { y: selectedElement.y + step });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selectedElement,
    clipboard,
    currentPage,
    history,
    handleSaveNow,
    handleDeleteElement,
    handleDuplicateElement,
    handleElementChange,
    updateCurrentPage,
  ]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
          Loading visual editor…
        </div>
      </div>
    );
  }

  if (notFound || !template || !currentPage) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-slate-50 p-6 text-center dark:bg-slate-950">
        <AlertCircle className="h-8 w-8 text-slate-400" />
        <h1 className="text-base font-semibold text-slate-900 dark:text-white">Template not found</h1>
        <p className="text-xs text-slate-500">It may have been deleted from local storage.</p>
        <Link to="/dashboard">
          <Button variant="primary" size="sm">Back to Dashboard</Button>
        </Link>
      </div>
    );
  }

  const layersDesc = [...currentPage.elements].sort((a, b) => b.zIndex - a.zIndex);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Toolbar */}
      <header className="flex h-13 shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex min-w-0 items-center gap-2">
          <Link to="/dashboard">
            <Button variant="ghost" size="sm" className="h-8 px-2" aria-label="Back to dashboard">
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden md:inline">Dashboard</span>
            </Button>
          </Link>
          <div className="h-5 w-px bg-slate-200 dark:bg-slate-700" />
          <input
            type="text"
            aria-label="Template name"
            value={template.name}
            onChange={(e) => history.set((prev) => (prev ? { ...prev, name: e.target.value } : prev))}
            className="w-36 rounded-md border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-slate-900 hover:border-slate-200 focus:border-brand-500 focus:bg-white focus:outline-none sm:w-56 dark:text-white dark:hover:border-slate-700 dark:focus:bg-slate-950"
          />
          <span
            className={cn(
              'hidden items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium lg:inline-flex',
              autosave.status === 'saved'
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                : autosave.status === 'saving'
                  ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  : autosave.status === 'error'
                    ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                    : 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
            )}
            title={autosave.error ?? undefined}
          >
            {autosave.status === 'saved' && <Check className="h-3 w-3" />}
            {autosave.status === 'saving' && <Loader2 className="h-3 w-3 animate-spin" />}
            {autosave.status === 'error' && <AlertCircle className="h-3 w-3" />}
            {autosave.status === 'saved'
              ? 'Saved'
              : autosave.status === 'saving'
                ? 'Saving…'
                : autosave.status === 'error'
                  ? 'Save error'
                  : 'Unsaved'}
          </span>
        </div>

        {/* Center Undo/Redo & Zoom */}
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="xs"
            className="h-8 w-8 p-0"
            onClick={() => history.undo()}
            disabled={!history.canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
          >
            <Undo2 className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="xs"
            className="h-8 w-8 p-0"
            onClick={() => history.redo()}
            disabled={!history.canRedo}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
          >
            <Redo2 className="h-4 w-4" />
          </Button>
          <div className="mx-1 hidden h-5 w-px bg-slate-200 sm:block dark:bg-slate-700" />
          <Button
            variant={showGrid ? 'secondary' : 'ghost'}
            size="xs"
            className="hidden h-8 w-8 p-0 sm:inline-flex"
            onClick={() => setShowGrid((v) => !v)}
            title="Toggle grid"
            aria-label="Toggle grid"
          >
            <Grid2x2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant={snapEnabled ? 'secondary' : 'ghost'}
            size="xs"
            className="hidden h-8 w-8 p-0 sm:inline-flex"
            onClick={() => setSnapEnabled((v) => !v)}
            title="Toggle snapping & guides"
            aria-label="Toggle snapping"
          >
            <Magnet className="h-3.5 w-3.5" />
          </Button>
          <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />
          <Button
            variant="ghost"
            size="xs"
            className="h-8 w-7 p-0"
            onClick={() => setZoom((z) => Math.max(0.2, Math.round((z - 0.15) * 100) / 100))}
            aria-label="Zoom out"
          >
            <Minus className="h-3.5 w-3.5" />
          </Button>
          <span className="w-11 text-center font-mono text-[11px] font-medium text-slate-600 dark:text-slate-300">
            {Math.round(zoom * 100)}%
          </span>
          <Button
            variant="ghost"
            size="xs"
            className="h-8 w-7 p-0"
            onClick={() => setZoom((z) => Math.min(4, Math.round((z + 0.15) * 100) / 100))}
            aria-label="Zoom in"
          >
            <Plus className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="xs"
            className="h-8 w-8 p-0"
            onClick={() => fitToScreen(template)}
            title="Fit to screen"
            aria-label="Fit to screen"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </Button>
        </div>

        {/* Right Actions */}
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            variant="ghost"
            size="xs"
            className="h-8 w-8 p-0 lg:hidden"
            onClick={() => setShowLeftPanel((v) => !v)}
            aria-label="Toggle tools panel"
          >
            <PanelLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="xs"
            className="h-8 w-8 p-0 lg:hidden"
            onClick={() => setShowRightPanel((v) => !v)}
            aria-label="Toggle properties panel"
          >
            <PanelRight className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={() => void handleSaveNow()}>
            <Save className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Save</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => setPreviewOpen(true)}>
            <Eye className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Preview</span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={async () => {
              await autosave.saveNow();
              void generateAndPersistThumbnail(template);
              navigate(`/generate/${template.id}`);
            }}
          >
            <Play className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Generate Documents</span>
            <span className="md:hidden">Generate</span>
          </Button>
        </div>
      </header>

      {/* Main 3-pane Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Sidebar */}
        {showLeftPanel && (
          <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex-1 overflow-y-auto p-3">
              {/* Page / Side Switcher */}
              <div className="mb-4">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Pages / Sides
                  </span>
                  <button
                    type="button"
                    onClick={handleAddPage}
                    className="inline-flex items-center gap-0.5 text-[11px] font-medium text-brand-600 hover:text-brand-700 dark:text-brand-400"
                  >
                    <Plus className="h-3 w-3" />
                    Add
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {template.pages.map((p, idx) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setPageIndex(idx);
                        setSelectedId(null);
                      }}
                      className={cn(
                        'rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
                        idx === pageIndex
                          ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800',
                      )}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Add Elements */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Add Fields
                </div>
                <button
                  type="button"
                  onClick={() => addElement('text', 'dynamic', { name: 'Full Name', fieldKey: 'full_name' })}
                  className="flex w-full items-center gap-2.5 rounded-lg border border-slate-200 px-2.5 py-2 text-left text-xs font-medium text-slate-800 transition-colors hover:border-brand-300 hover:bg-brand-50/40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Type className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                  Dynamic Text Field
                </button>
                <button
                  type="button"
                  onClick={() => addElement('text', 'static', { name: 'Heading / Label', staticValue: 'Static Text' })}
                  className="flex w-full items-center gap-2.5 rounded-lg border border-slate-200 px-2.5 py-2 text-left text-xs font-medium text-slate-800 transition-colors hover:border-brand-300 hover:bg-brand-50/40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Type className="h-4 w-4 text-slate-500" />
                  Static Text
                </button>
                <button
                  type="button"
                  onClick={() => addElement('image', 'dynamic', { name: 'Photo', fieldKey: 'photo' })}
                  className="flex w-full items-center gap-2.5 rounded-lg border border-slate-200 px-2.5 py-2 text-left text-xs font-medium text-slate-800 transition-colors hover:border-brand-300 hover:bg-brand-50/40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ImagePlus className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                  Dynamic Photo Slot
                </button>
                <label className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 px-2.5 py-2 text-left text-xs font-medium text-slate-800 transition-colors hover:border-brand-300 hover:bg-brand-50/40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
                  <ImagePlus className="h-4 w-4 text-slate-500" />
                  Static Image / Logo
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp"
                    className="sr-only"
                    onChange={handleUploadStaticImage}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => addElement('qrcode', 'dynamic', { name: 'QR Code', fieldKey: 'student_id' })}
                  className="flex w-full items-center gap-2.5 rounded-lg border border-slate-200 px-2.5 py-2 text-left text-xs font-medium text-slate-800 transition-colors hover:border-brand-300 hover:bg-brand-50/40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <QrCode className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                  QR Code
                </button>

                <div className="pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Shapes
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => addElement('shape', 'static', { shapeKind: 'rect' })}
                    className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 py-1.5 text-[11px] font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <Square className="h-3.5 w-3.5" /> Rect
                  </button>
                  <button
                    type="button"
                    onClick={() => addElement('shape', 'static', { shapeKind: 'rounded_rect' })}
                    className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 py-1.5 text-[11px] font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <Square className="h-3.5 w-3.5 rounded" /> Card
                  </button>
                  <button
                    type="button"
                    onClick={() => addElement('shape', 'static', { shapeKind: 'ellipse' })}
                    className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 py-1.5 text-[11px] font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <Circle className="h-3.5 w-3.5" /> Circle
                  </button>
                  <button
                    type="button"
                    onClick={() => addElement('shape', 'static', { shapeKind: 'line' })}
                    className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 py-1.5 text-[11px] font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <Minus className="h-3.5 w-3.5" /> Line
                  </button>
                </div>
              </div>

              {/* Layers Panel */}
              <div className="mt-5 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <Layers className="h-3.5 w-3.5" />
                  Layers ({layersDesc.length})
                </div>
                <div className="space-y-1">
                  {layersDesc.length === 0 ? (
                    <p className="text-[11px] text-slate-400">No elements on this page yet.</p>
                  ) : (
                    layersDesc.map((el) => (
                      <div
                        key={el.id}
                        className={cn(
                          'flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs transition-colors',
                          el.id === selectedId
                            ? 'border-brand-400 bg-brand-50 text-brand-900 dark:border-brand-600 dark:bg-brand-950/60 dark:text-brand-100'
                            : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/70',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedId(el.id)}
                          className="min-w-0 flex-1 truncate text-left font-medium"
                        >
                          {el.name}
                          {el.mode === 'dynamic' && el.fieldKey && (
                            <span className="ml-1 font-mono text-[10px] opacity-60">
                              {`{{${el.fieldKey}}}`}
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          className="rounded p-0.5 opacity-60 hover:opacity-100"
                          aria-label={el.visible ? 'Hide layer' : 'Show layer'}
                          onClick={() => handleElementChange(el.id, { visible: !el.visible })}
                        >
                          {el.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                        </button>
                        <button
                          type="button"
                          className="rounded p-0.5 opacity-60 hover:opacity-100"
                          aria-label={el.locked ? 'Unlock layer' : 'Lock layer'}
                          onClick={() => handleElementChange(el.id, { locked: !el.locked })}
                        >
                          {el.locked ? <Lock className="h-3 w-3 text-amber-600" /> : <Unlock className="h-3 w-3" />}
                        </button>
                        <button
                          type="button"
                          className="rounded p-0.5 text-rose-500 opacity-60 hover:opacity-100"
                          aria-label="Delete layer"
                          onClick={() => handleDeleteElement(el.id)}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
                <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-slate-50 px-2 py-1.5 text-[11px] text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
                  <Lock className="h-3 w-3 shrink-0" />
                  Background layer (locked)
                </div>
              </div>
            </div>
          </aside>
        )}

        {/* Center Canvas Workspace */}
        <main
          ref={viewportRef}
          className="bg-grid-editor flex flex-1 items-center justify-center overflow-auto p-8"
        >
          <CanvasStage
            page={currentPage}
            canonical={template.canonical}
            zoom={zoom}
            showGrid={showGrid}
            snapEnabled={snapEnabled}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onElementChange={handleElementChange}
            onCommitHistory={() => history.commitSnapshot()}
            stageRef={stageRef}
          />
        </main>

        {/* Right Properties Panel */}
        {showRightPanel && (
          <aside className="w-72 shrink-0 overflow-y-auto border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <RightPropertiesPanel
              page={currentPage}
              selectedElement={selectedElement}
              onUpdateElement={(id, patch) => handleElementChange(id, patch)}
              onReorderElement={handleReorderElement}
              onDuplicateElement={handleDuplicateElement}
              onDeleteElement={handleDeleteElement}
              onUpdateBackground={(bgPatch) =>
                updateCurrentPage((p) => ({ ...p, background: { ...p.background, ...bgPatch } }))
              }
              onReplaceBackgroundFile={(f) => void handleReplaceBackground(f)}
              onUpdatePageLabel={(label) => updateCurrentPage((p) => ({ ...p, label }))}
            />
          </aside>
        )}
      </div>

      <PreviewQuickModal
        open={previewOpen}
        template={template}
        pageIndex={pageIndex}
        onClose={() => setPreviewOpen(false)}
        onChangePage={setPageIndex}
      />
    </div>
  );
}
