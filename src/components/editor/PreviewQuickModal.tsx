import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import type { RenderWarning } from '../../types/generation';
import type { TemplateDocument } from '../../types/template';
import { getAssetsByIds } from '../../lib/storage/assetRepo';
import { collectTemplateAssetIds } from '../../lib/storage/templateRepo';
import { renderPdfPageToBlob } from '../../lib/rendering/pdfBackground';
import { renderPageToCanvasContext, type DrawableImage } from '../../lib/rendering/canvasRender';
import { renderQrToCanvas } from '../../lib/qr/generate';
import { Button, Modal } from '../ui';

export function PreviewQuickModal({
  open,
  template,
  pageIndex,
  onClose,
  onChangePage,
}: {
  open: boolean;
  template: TemplateDocument;
  pageIndex: number;
  onClose: () => void;
  onChangePage: (idx: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rendering, setRendering] = useState(false);
  const [warnings, setWarnings] = useState<RenderWarning[]>([]);

  useEffect(() => {
    if (!open) return;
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

        const sampleValues: Record<string, string> = {};
        for (const el of page.elements) {
          if (el.mode === 'dynamic' && el.fieldKey) {
            sampleValues[el.fieldKey] = el.sampleValue || el.defaultValue || `Sample ${el.name}`;
          }
        }

        if (!active || !canvasRef.current) return;
        const targetW = Math.min(1100, Math.round(template.canonical.width * 1.5));
        const targetH = Math.round(targetW * (template.physical.heightMm / template.physical.widthMm));
        canvasRef.current.width = targetW;
        canvasRef.current.height = targetH;
        const ctx = canvasRef.current.getContext('2d');
        if (!ctx) return;

        const warns = await renderPageToCanvasContext(ctx, targetW, targetH, {
          page,
          pageIndex,
          physical: template.physical,
          canonical: template.canonical,
          values: sampleValues,
          mode: 'preview',
          dpi: 144,
          backgroundImage: bgImg,
          staticImages,
          photoImage: null,
          renderQr: async (c, s, o) => renderQrToCanvas(c, s, o),
        });
        if (active) setWarnings(warns);

        if (bgImg && 'close' in bgImg) bgImg.close();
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
  }, [open, template, pageIndex]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Sample Preview (Shared Render Engine)"
      description="Preview rendered with the exact same pipeline used for PNG/JPG/ZIP exports using each field's sample value."
      maxWidth="max-w-4xl"
      footer={
        <div className="flex w-full items-center justify-between">
          <div className="flex items-center gap-1.5">
            {template.pages.length > 1 &&
              template.pages.map((p, idx) => (
                <Button
                  key={p.id}
                  variant={idx === pageIndex ? 'primary' : 'outline'}
                  size="xs"
                  onClick={() => onChangePage(idx)}
                >
                  {p.label}
                </Button>
              ))}
          </div>
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="relative flex min-h-[260px] flex-col items-center justify-center rounded-xl bg-slate-100 p-4 dark:bg-slate-800/60">
        {rendering && (
          <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-white/70 dark:bg-slate-950/70">
            <Loader2 className="h-5 w-5 animate-spin text-brand-600" />
          </div>
        )}
        <canvas
          ref={canvasRef}
          className="max-h-[60vh] max-w-full rounded-md bg-white shadow-md ring-1 ring-slate-900/10"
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
    </Modal>
  );
}
