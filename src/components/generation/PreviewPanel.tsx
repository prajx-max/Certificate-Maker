import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Loader2, Search } from 'lucide-react';
import type { RenderWarning } from '../../types/generation';
import type { FieldMapping, PhotoAsset, SpreadsheetRecord } from '../../types/spreadsheet';
import type { DateFormat, TemplateDocument } from '../../types/template';
import { getAssetsByIds } from '../../lib/storage/assetRepo';
import { collectTemplateAssetIds } from '../../lib/storage/templateRepo';
import { mapRecordValues } from '../../lib/spreadsheet/mapping';
import { renderPdfPageToBlob } from '../../lib/rendering/pdfBackground';
import { renderPageToCanvasContext, type DrawableImage } from '../../lib/rendering/canvasRender';
import { renderQrToCanvas } from '../../lib/qr/generate';
import { Button, Card, Input } from '../ui';

export function PreviewPanel({
  template,
  records,
  mappings,
  globalDateFormat,
  photos,
  photoAssignments,
}: {
  template: TemplateDocument;
  records: SpreadsheetRecord[];
  mappings: FieldMapping[];
  globalDateFormat: DateFormat;
  photos: PhotoAsset[];
  photoAssignments: Record<string, string>;
}) {
  const activeRecords = useMemo(() => records.filter((r) => !r.excluded), [records]);
  const [search, setSearch] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [pageIndex, setPageIndex] = useState(0);
  const [rendering, setRendering] = useState(false);
  const [warnings, setWarnings] = useState<RenderWarning[]>([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return activeRecords;
    return activeRecords.filter((rec) =>
      Object.values(rec.values).some((v) => v.toLowerCase().includes(q)),
    );
  }, [activeRecords, search]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [search]);

  const safeIdx = Math.max(0, Math.min(filteredRecords.length - 1, selectedIndex));
  const currentRecord = filteredRecords[safeIdx] ?? null;
  const photoMap = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);

  useEffect(() => {
    if (!currentRecord) return;
    let active = true;
    const page = template.pages[pageIndex] ?? template.pages[0];
    if (!page) return;

    (async () => {
      setRendering(true);
      setWarnings([]);
      try {
        const assetsMap = await getAssetsByIds(collectTemplateAssetIds(template));
        let bgImg: DrawableImage | null = null;
        if (page.background.kind === 'pdf' && page.background.assetId) {
          const asset = assetsMap.get(page.background.assetId);
          if (asset) {
            const { blob } = await renderPdfPageToBlob(asset.blob, page.background.pdfPageIndex ?? 0, 150);
            bgImg = await createImageBitmap(blob);
          }
        } else if (page.background.kind === 'image' && page.background.assetId) {
          const asset = assetsMap.get(page.background.assetId);
          if (asset) bgImg = await createImageBitmap(asset.blob);
        }

        const staticImages = new Map<string, DrawableImage>();
        for (const el of page.elements) {
          if (el.type === 'image' && el.mode === 'static' && el.assetId) {
            const asset = assetsMap.get(el.assetId);
            if (asset) staticImages.set(el.assetId, await createImageBitmap(asset.blob));
          }
        }

        let photoImg: DrawableImage | null = null;
        const assignedPhotoId = photoAssignments[currentRecord.id];
        const photoAsset = assignedPhotoId ? photoMap.get(assignedPhotoId) : undefined;
        if (photoAsset) {
          photoImg = await createImageBitmap(photoAsset.blob);
        }

        const mappedValues = mapRecordValues(currentRecord.values, mappings, globalDateFormat);

        if (!active || !canvasRef.current) {
          if (bgImg && 'close' in bgImg) bgImg.close();
          if (photoImg && 'close' in photoImg) photoImg.close();
          return;
        }

        const targetW = Math.min(1000, Math.round(template.canonical.width * 1.4));
        const targetH = Math.max(100, Math.round(targetW * (template.physical.heightMm / template.physical.widthMm)));
        canvasRef.current.width = targetW;
        canvasRef.current.height = targetH;
        const ctx = canvasRef.current.getContext('2d');
        if (!ctx) return;

        const warns = await renderPageToCanvasContext(ctx, targetW, targetH, {
          page,
          pageIndex,
          physical: template.physical,
          canonical: template.canonical,
          values: mappedValues,
          mode: 'preview',
          dpi: 144,
          backgroundImage: bgImg,
          staticImages,
          photoImage: photoImg,
          renderQr: async (c, s, o) => renderQrToCanvas(c, s, o),
        });

        if (active) setWarnings(warns);

        if (bgImg && 'close' in bgImg) bgImg.close();
        if (photoImg && 'close' in photoImg) photoImg.close();
        for (const img of staticImages.values()) {
          if ('close' in img) img.close();
        }
      } finally {
        if (active) setRendering(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [template, currentRecord, pageIndex, mappings, globalDateFormat, photoAssignments, photoMap]);

  if (activeRecords.length === 0) {
    return (
      <Card className="p-8 text-center text-xs text-slate-500">
        No active recipient records to preview. Import a spreadsheet or un-exclude rows first.
      </Card>
    );
  }

  return (
    <Card className="overflow-hidden p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="relative min-w-[180px] flex-1 max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <Input
            placeholder="Search by name or ID…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 pl-8 text-xs"
          />
        </div>

        <div className="flex items-center gap-1.5">
          {template.pages.length > 1 && (
            <div className="mr-2 flex gap-1 rounded-lg border border-slate-200 p-0.5 dark:border-slate-700">
              {template.pages.map((p, idx) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPageIndex(idx)}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                    idx === pageIndex
                      ? 'bg-brand-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
          <Button
            variant="outline"
            size="xs"
            disabled={safeIdx <= 0}
            onClick={() => setSelectedIndex((i) => Math.max(0, i - 1))}
            aria-label="Previous recipient"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <span className="min-w-[68px] text-center font-mono text-[11px] text-slate-600 dark:text-slate-300">
            {filteredRecords.length === 0 ? '0 / 0' : `${safeIdx + 1} / ${filteredRecords.length}`}
          </span>
          <Button
            variant="outline"
            size="xs"
            disabled={safeIdx >= filteredRecords.length - 1}
            onClick={() => setSelectedIndex((i) => Math.min(filteredRecords.length - 1, i + 1))}
            aria-label="Next recipient"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Quick switch chips for first 5 records */}
      {filteredRecords.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {filteredRecords.slice(0, 6).map((rec, idx) => {
            const label =
              rec.values.full_name || rec.values.name || Object.values(rec.values)[0] || `Row ${rec.rowIndex}`;
            return (
              <button
                key={rec.id}
                type="button"
                onClick={() => setSelectedIndex(idx)}
                className={`max-w-[160px] truncate rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                  idx === safeIdx
                    ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}

      {/* Preview Canvas */}
      <div className="relative flex min-h-[260px] items-center justify-center rounded-xl bg-slate-100 p-4 dark:bg-slate-800/60">
        {rendering && (
          <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-white/60 dark:bg-slate-950/60">
            <Loader2 className="h-5 w-5 animate-spin text-brand-600" />
          </div>
        )}
        <canvas
          ref={canvasRef}
          data-testid="preview-canvas"
          className="max-h-[52vh] max-w-full rounded bg-white shadow-md ring-1 ring-slate-900/10"
        />
      </div>

      {warnings.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {warnings.map((w, i) => (
            <div
              key={i}
              className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{w.message}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
