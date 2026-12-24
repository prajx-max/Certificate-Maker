import { useEffect, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  FilePlus2,
  FileText,
  Upload,
} from 'lucide-react';
import type {
  BackgroundFit,
  DocumentType,
  Orientation,
  TemplateDocument,
  Unit,
} from '../../types/template';
import { DIMENSION_PRESETS, DOCUMENT_TYPES } from '../../lib/templates/presets';
import { createBlankTemplate, createId } from '../../lib/templates/defaults';
import { saveAsset } from '../../lib/storage/assetRepo';
import { saveTemplate } from '../../lib/storage/templateRepo';
import {
  checkImagePrintResolution,
  mmToUnit,
  roundTo,
  unitToMm,
} from '../../lib/units/convert';
import {
  formatBytes,
  readImageDimensions,
  validateBackgroundFile,
} from '../../lib/validation/files';
import { inspectPdfBlob, type PdfPageInfo } from '../../lib/rendering/pdfBackground';
import { Button, Input, Label, Modal, Select, Toggle, cn } from '../ui';

interface UploadedBgState {
  file: File;
  kind: 'image' | 'pdf';
  widthPx: number;
  heightPx: number;
  pdfPages?: PdfPageInfo[];
  selectedPages: number[]; // 0-based
  previewUrl?: string;
}

export function CreateTemplateWizardModal({
  open,
  defaultUnit = 'mm',
  defaultDpi = 300,
  onClose,
  onCreated,
}: {
  open: boolean;
  defaultUnit?: Unit;
  defaultDpi?: number;
  onClose: () => void;
  onCreated: (tpl: TemplateDocument) => void;
}) {
  const [name, setName] = useState('');
  const [docType, setDocType] = useState<DocumentType>('certificate');
  const [method, setMethod] = useState<'upload' | 'blank'>('upload');
  const [presetId, setPresetId] = useState<string>('a4_landscape');
  const [unit, setUnit] = useState<Unit>(defaultUnit);
  const [width, setWidth] = useState<number>(297);
  const [height, setHeight] = useState<number>(210);
  const [dpi, setDpi] = useState<number>(defaultDpi);
  const [doubleSided, setDoubleSided] = useState<boolean>(false);
  const [bgFit, setBgFit] = useState<BackgroundFit>('fit');
  const [uploadedBg, setUploadedBg] = useState<UploadedBgState | null>(null);
  const [uploadedBackBg, setUploadedBackBg] = useState<UploadedBgState | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setUploadError(null);
  }, [open]);

  useEffect(() => {
    return () => {
      if (uploadedBg?.previewUrl) URL.revokeObjectURL(uploadedBg.previewUrl);
      if (uploadedBackBg?.previewUrl) URL.revokeObjectURL(uploadedBackBg.previewUrl);
    };
  }, [uploadedBg, uploadedBackBg]);

  const applyPreset = (id: string) => {
    setPresetId(id);
    const p = DIMENSION_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setUnit(p.unit);
    setWidth(p.width);
    setHeight(p.height);
  };

  const handleSelectDocType = (type: DocumentType) => {
    setDocType(type);
    const info = DOCUMENT_TYPES.find((d) => d.id === type);
    if (info) {
      applyPreset(info.defaultPresetId);
      setDoubleSided(type === 'student_id' || type === 'employee_id');
    }
  };

  const handleUnitChange = (nextUnit: Unit) => {
    const wMm = unitToMm(width, unit, dpi);
    const hMm = unitToMm(height, unit, dpi);
    setUnit(nextUnit);
    setWidth(roundTo(mmToUnit(wMm, nextUnit, dpi), nextUnit === 'px' ? 0 : 2));
    setHeight(roundTo(mmToUnit(hMm, nextUnit, dpi), nextUnit === 'px' ? 0 : 2));
  };

  const parseBgFile = async (file: File): Promise<UploadedBgState> => {
    const valid = validateBackgroundFile(file);
    if (!valid.ok) throw new Error(valid.error);

    if (valid.kind === 'image') {
      const dims = await readImageDimensions(file);
      return {
        file,
        kind: 'image',
        widthPx: dims.width,
        heightPx: dims.height,
        selectedPages: [0],
        previewUrl: URL.createObjectURL(file),
      };
    }

    const pdfInfo = await inspectPdfBlob(file);
    if (pdfInfo.pageCount === 0) throw new Error('The uploaded PDF has no pages.');
    return {
      file,
      kind: 'pdf',
      widthPx: pdfInfo.pages[0].widthPt,
      heightPx: pdfInfo.pages[0].heightPt,
      pdfPages: pdfInfo.pages,
      selectedPages: [0],
    };
  };

  const handleFrontUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    setParsing(true);
    try {
      const parsed = await parseBgFile(file);
      setUploadedBg((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return parsed;
      });
      if (!name.trim()) {
        setName(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
      }
      // Offer PDF exact page size match automatically
      if (parsed.kind === 'pdf' && parsed.pdfPages?.[0]) {
        const p0 = parsed.pdfPages[0];
        setPresetId('custom');
        setUnit('mm');
        setWidth(roundTo(p0.widthMm, 2));
        setHeight(roundTo(p0.heightMm, 2));
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to process uploaded file.');
    } finally {
      setParsing(false);
    }
  };

  const handleBackUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    setParsing(true);
    try {
      const parsed = await parseBgFile(file);
      setUploadedBackBg((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return parsed;
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to process back-side file.');
    } finally {
      setParsing(false);
    }
  };

  const togglePdfPageSelection = (pageIdx: number) => {
    setUploadedBg((prev) => {
      if (!prev || prev.kind !== 'pdf') return prev;
      const exists = prev.selectedPages.includes(pageIdx);
      if (exists && prev.selectedPages.length === 1) return prev; // keep at least 1
      const next = exists
        ? prev.selectedPages.filter((p) => p !== pageIdx)
        : [...prev.selectedPages, pageIdx].sort((a, b) => a - b);
      return { ...prev, selectedPages: next };
    });
  };

  const physicalWidthMm = unitToMm(width, unit, dpi);
  const physicalHeightMm = unitToMm(height, unit, dpi);
  const orientation: Orientation = physicalWidthMm >= physicalHeightMm ? 'landscape' : 'portrait';

  const resolutionCheck =
    method === 'upload' && uploadedBg?.kind === 'image'
      ? checkImagePrintResolution(uploadedBg.widthPx, uploadedBg.heightPx, physicalWidthMm, physicalHeightMm, 300)
      : null;

  const canCreate =
    width > 0 &&
    height > 0 &&
    (method === 'blank' || uploadedBg !== null) &&
    !parsing &&
    !submitting;

  const handleSubmit = async () => {
    if (!canCreate) return;
    setSubmitting(true);
    setUploadError(null);
    try {
      const docTypeInfo = DOCUMENT_TYPES.find((d) => d.id === docType);
      const finalName = name.trim() || `Untitled ${docTypeInfo?.label ?? 'Template'}`;
      const pdfSelectedCount =
        method === 'upload' && uploadedBg?.kind === 'pdf' ? uploadedBg.selectedPages.length : 1;
      const isDoubleSided = Boolean(docTypeInfo?.supportsDoubleSided && doubleSided);

      const tpl = createBlankTemplate({
        name: finalName,
        documentType: docType,
        width,
        height,
        unit,
        dpi,
        orientation,
        doubleSided: isDoubleSided && pdfSelectedCount <= 1,
        pageCount: pdfSelectedCount > 1 ? pdfSelectedCount : 1,
      });

      if (method === 'upload' && uploadedBg) {
        const asset = await saveAsset({
          id: createId('asset'),
          templateId: tpl.id,
          kind: uploadedBg.kind === 'pdf' ? 'background_pdf' : 'background_image',
          name: uploadedBg.file.name,
          mimeType: uploadedBg.file.type || (uploadedBg.kind === 'pdf' ? 'application/pdf' : 'image/png'),
          blob: uploadedBg.file,
          width: uploadedBg.widthPx,
          height: uploadedBg.heightPx,
          pageCount: uploadedBg.pdfPages?.length,
        });

        if (uploadedBg.kind === 'pdf') {
          uploadedBg.selectedPages.forEach((pdfPageIdx, i) => {
            if (!tpl.pages[i]) return;
            tpl.pages[i].label =
              isDoubleSided && uploadedBg.selectedPages.length === 2
                ? i === 0
                  ? 'Front'
                  : 'Back'
                : `Page ${pdfPageIdx + 1}`;
            tpl.pages[i].background = {
              kind: 'pdf',
              assetId: asset.id,
              pdfPageIndex: pdfPageIdx,
              originalWidth: uploadedBg.pdfPages?.[pdfPageIdx]?.widthPt ?? uploadedBg.widthPx,
              originalHeight: uploadedBg.pdfPages?.[pdfPageIdx]?.heightPt ?? uploadedBg.heightPx,
              mimeType: 'application/pdf',
              color: '#ffffff',
              placement: { fit: bgFit, x: 0, y: 0, scale: 1 },
            };
          });
        } else {
          tpl.pages[0].background = {
            kind: 'image',
            assetId: asset.id,
            originalWidth: uploadedBg.widthPx,
            originalHeight: uploadedBg.heightPx,
            mimeType: uploadedBg.file.type || 'image/png',
            color: '#ffffff',
            placement: { fit: bgFit, x: 0, y: 0, scale: 1 },
          };
        }

        // Optional separate back-side upload for ID cards
        if (isDoubleSided && tpl.pages[1] && uploadedBackBg) {
          const backAsset = await saveAsset({
            id: createId('asset'),
            templateId: tpl.id,
            kind: uploadedBackBg.kind === 'pdf' ? 'background_pdf' : 'background_image',
            name: uploadedBackBg.file.name,
            mimeType:
              uploadedBackBg.file.type || (uploadedBackBg.kind === 'pdf' ? 'application/pdf' : 'image/png'),
            blob: uploadedBackBg.file,
            width: uploadedBackBg.widthPx,
            height: uploadedBackBg.heightPx,
            pageCount: uploadedBackBg.pdfPages?.length,
          });
          tpl.pages[1].background = {
            kind: uploadedBackBg.kind,
            assetId: backAsset.id,
            pdfPageIndex: uploadedBackBg.kind === 'pdf' ? uploadedBackBg.selectedPages[0] ?? 0 : undefined,
            originalWidth: uploadedBackBg.widthPx,
            originalHeight: uploadedBackBg.heightPx,
            mimeType: backAsset.mimeType,
            color: '#ffffff',
            placement: { fit: bgFit, x: 0, y: 0, scale: 1 },
          };
        }
      }

      const saved = await saveTemplate(tpl);
      // Reset wizard state
      setName('');
      setUploadedBg(null);
      setUploadedBackBg(null);
      onCreated(saved);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not create template.');
    } finally {
      setSubmitting(false);
    }
  };

  const docTypeInfo = DOCUMENT_TYPES.find((d) => d.id === docType);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create Template"
      description="Choose a document type, upload your existing PNG/JPG/PDF design or start blank, and set physical dimensions."
      maxWidth="max-w-2xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSubmit} disabled={!canCreate} loading={submitting}>
            Open Visual Editor
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {/* Template name */}
        <div>
          <Label htmlFor="tpl-name">Template Name</Label>
          <Input
            id="tpl-name"
            className="mt-1"
            placeholder="e.g., Annual Robotics Workshop Certificate"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        {/* Document Type */}
        <div>
          <Label className="mb-1.5">Document Type</Label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {DOCUMENT_TYPES.map((info) => {
              const selected = docType === info.id;
              return (
                <button
                  key={info.id}
                  type="button"
                  onClick={() => handleSelectDocType(info.id)}
                  className={cn(
                    'rounded-xl border p-2.5 text-left transition-colors',
                    selected
                      ? 'border-brand-500 bg-brand-50/70 dark:border-brand-500 dark:bg-brand-950/40'
                      : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/60',
                  )}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {info.supportsDoubleSided ? (
                      <CreditCard className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                    )}
                    {info.label}
                  </div>
                  <p className="mt-1 line-clamp-2 text-[10px] leading-snug text-slate-500 dark:text-slate-400">
                    {info.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Creation method */}
        <div>
          <Label className="mb-1.5">Starting Design</Label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMethod('upload')}
              className={cn(
                'flex items-center gap-2 rounded-xl border p-3 text-left text-xs font-medium transition-colors',
                method === 'upload'
                  ? 'border-brand-500 bg-brand-50/70 text-brand-900 dark:bg-brand-950/40 dark:text-brand-100'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800',
              )}
            >
              <Upload className="h-4 w-4 shrink-0" />
              <span>
                <span className="block font-semibold">Upload existing design</span>
                <span className="block text-[10px] font-normal opacity-80">PNG, JPG, JPEG, or PDF</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => setMethod('blank')}
              className={cn(
                'flex items-center gap-2 rounded-xl border p-3 text-left text-xs font-medium transition-colors',
                method === 'blank'
                  ? 'border-brand-500 bg-brand-50/70 text-brand-900 dark:bg-brand-950/40 dark:text-brand-100'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800',
              )}
            >
              <FilePlus2 className="h-4 w-4 shrink-0" />
              <span>
                <span className="block font-semibold">Start with blank canvas</span>
                <span className="block text-[10px] font-normal opacity-80">Build with shapes &amp; logos</span>
              </span>
            </button>
          </div>
        </div>

        {/* Double-sided toggle for cards */}
        {docTypeInfo?.supportsDoubleSided && (
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Front and back design
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Creates two sides (Front and Back) for double-sided ID cards or passes.
              </div>
            </div>
            <Toggle checked={doubleSided} onChange={setDoubleSided} label="Front and back design" />
          </div>
        )}

        {/* File Upload UI */}
        {method === 'upload' && (
          <div className="space-y-3">
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 py-5 text-center transition-colors hover:border-brand-400 hover:bg-brand-50/30 dark:border-slate-700 dark:bg-slate-900/50 dark:hover:border-brand-500">
              <Upload className="h-6 w-6 text-slate-400" />
              <span className="mt-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                {uploadedBg ? uploadedBg.file.name : doubleSided ? 'Upload front design (PNG, JPG, PDF)' : 'Click to choose PNG, JPG, or PDF'}
              </span>
              <span className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {uploadedBg
                  ? `${formatBytes(uploadedBg.file.size)} • ${uploadedBg.kind === 'pdf' ? `${uploadedBg.pdfPages?.length ?? 1} PDF page(s)` : `${uploadedBg.widthPx} × ${uploadedBg.heightPx} px`}`
                  : 'Stays 100% in your browser — never uploaded to a server'}
              </span>
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"
                className="sr-only"
                onChange={handleFrontUpload}
                data-testid="wizard-bg-input"
              />
            </label>

            {uploadedBg?.kind === 'pdf' && uploadedBg.pdfPages && uploadedBg.pdfPages.length > 1 && (
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <div className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Select PDF page(s) to import
                </div>
                <div className="flex flex-wrap gap-2">
                  {uploadedBg.pdfPages.map((p) => {
                    const active = uploadedBg.selectedPages.includes(p.pageIndex);
                    return (
                      <button
                        key={p.pageIndex}
                        type="button"
                        onClick={() => togglePdfPageSelection(p.pageIndex)}
                        className={cn(
                          'rounded-lg border px-2.5 py-1 text-xs font-medium',
                          active
                            ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                            : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-400',
                        )}
                      >
                        Page {p.pageIndex + 1} ({Math.round(p.widthMm)}×{Math.round(p.heightMm)} mm)
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {doubleSided && docTypeInfo?.supportsDoubleSided && (
              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-dashed border-slate-300 bg-white px-3.5 py-2.5 text-xs hover:border-brand-400 dark:border-slate-700 dark:bg-slate-900">
                <span className="truncate font-medium text-slate-700 dark:text-slate-300">
                  {uploadedBackBg ? `Back: ${uploadedBackBg.file.name}` : 'Optional: Upload back-side design (PNG, JPG, PDF)'}
                </span>
                <span className="ml-2 shrink-0 text-brand-600 dark:text-brand-400">Browse</span>
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"
                  className="sr-only"
                  onChange={handleBackUpload}
                  data-testid="wizard-back-bg-input"
                />
              </label>
            )}

            {resolutionCheck && (
              <div
                className={cn(
                  'flex items-start gap-2 rounded-xl border px-3 py-2 text-xs',
                  resolutionCheck.status === 'good'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                    : resolutionCheck.status === 'fair'
                      ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200'
                      : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200',
                )}
              >
                {resolutionCheck.status === 'good' ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                )}
                <span>{resolutionCheck.message}</span>
              </div>
            )}

            <div>
              <Label htmlFor="bg-fit">Background Placement</Label>
              <Select
                id="bg-fit"
                className="mt-1"
                value={bgFit}
                onChange={(e) => setBgFit(e.target.value as BackgroundFit)}
              >
                <option value="fit">Fit (preserve aspect ratio, no cropping)</option>
                <option value="fill">Fill (cover entire page, preserve aspect ratio)</option>
                <option value="manual">Manual positioning (adjust in editor)</option>
              </Select>
            </div>
          </div>
        )}

        {/* Dimensions */}
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-900/40">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="dim-preset">Dimension Preset</Label>
              <Select
                id="dim-preset"
                className="mt-1"
                value={presetId}
                onChange={(e) => {
                  if (e.target.value === 'custom') {
                    setPresetId('custom');
                  } else {
                    applyPreset(e.target.value);
                  }
                }}
              >
                {DIMENSION_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} ({p.note})
                  </option>
                ))}
                <option value="custom">Custom dimensions</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="dim-unit">Units</Label>
              <Select
                id="dim-unit"
                className="mt-1"
                value={unit}
                onChange={(e) => handleUnitChange(e.target.value as Unit)}
              >
                <option value="mm">Millimeters (mm)</option>
                <option value="in">Inches (in)</option>
                <option value="px">Pixels (px at DPI)</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label htmlFor="dim-w">Width ({unit})</Label>
              <Input
                id="dim-w"
                type="number"
                step="any"
                min={1}
                className="mt-1"
                value={width}
                onChange={(e) => {
                  setPresetId('custom');
                  setWidth(Number(e.target.value));
                }}
              />
            </div>
            <div>
              <Label htmlFor="dim-h">Height ({unit})</Label>
              <Input
                id="dim-h"
                type="number"
                step="any"
                min={1}
                className="mt-1"
                value={height}
                onChange={(e) => {
                  setPresetId('custom');
                  setHeight(Number(e.target.value));
                }}
              />
            </div>
            <div>
              <Label htmlFor="dim-dpi">Reference DPI</Label>
              <Input
                id="dim-dpi"
                type="number"
                min={72}
                max={600}
                className="mt-1"
                value={dpi}
                onChange={(e) => setDpi(Math.max(72, Math.min(600, Number(e.target.value) || 300)))}
              />
            </div>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Physical size: {roundTo(physicalWidthMm, 1)} × {roundTo(physicalHeightMm, 1)} mm ({orientation})
          </p>
        </div>

        {uploadError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{uploadError}</span>
          </div>
        )}
      </div>
    </Modal>
  );
}
