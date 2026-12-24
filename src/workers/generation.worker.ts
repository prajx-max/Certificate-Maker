/// <reference lib="webworker" />
import type { CanonicalDimensions, PhysicalDimensions, TemplatePage } from '../types/template';
import type { WorkerInboundMessage, WorkerOutboundMessage } from '../types/worker';
import { renderQrToOffscreenCanvas } from '../lib/qr/generate';
import { renderPageToCanvasContext, type DrawableImage } from '../lib/rendering/canvasRender';
import { getExportPixelDimensions } from '../lib/units/convert';

const supportsOffscreen = typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function';

let physical: PhysicalDimensions | null = null;
let canonical: CanonicalDimensions | null = null;
let pages: TemplatePage[] = [];
let dpi = 300;
let format: 'png' | 'jpg' = 'png';
let jpgQuality = 0.92;
const assetBitmaps = new Map<string, ImageBitmap>();
const cancelledJobs = new Set<string>();

function postMsg(msg: WorkerOutboundMessage, transfer?: Transferable[]) {
  if (transfer && transfer.length > 0) {
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg, transfer);
  } else {
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg);
  }
}

function disposeBitmaps() {
  for (const bmp of assetBitmaps.values()) {
    try {
      bmp.close();
    } catch {
      // ignore
    }
  }
  assetBitmaps.clear();
}

self.onmessage = async (event: MessageEvent<WorkerInboundMessage>) => {
  const msg = event.data;

  try {
    if (msg.type === 'cancel') {
      cancelledJobs.add(msg.jobId);
      return;
    }

    if (msg.type === 'init') {
      disposeBitmaps();
      physical = msg.physical;
      canonical = msg.canonical;
      pages = msg.pages;
      dpi = msg.dpi;
      format = msg.format;
      jpgQuality = msg.jpgQuality;

      if (supportsOffscreen) {
        for (const asset of msg.assets) {
          if (asset.mimeType.includes('pdf')) continue;
          const blob = new Blob([asset.buffer], { type: asset.mimeType });
          const bmp = await createImageBitmap(blob);
          assetBitmaps.set(asset.assetId, bmp);
        }
      }

      postMsg({ type: 'ready', supportsOffscreen });
      return;
    }

    if (msg.type === 'render_batch') {
      if (!supportsOffscreen || !physical || !canonical) {
        postMsg({ type: 'error', message: 'OffscreenCanvas is unavailable in this worker.' });
        return;
      }

      const { width, height } = getExportPixelDimensions(physical, dpi);
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        postMsg({ type: 'error', message: 'Failed to create OffscreenCanvas 2D context.' });
        return;
      }

      const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
      let cancelled = false;

      for (const item of msg.items) {
        if (cancelledJobs.has(msg.jobId)) {
          cancelled = true;
          break;
        }
        const page = pages[item.pageIndex];
        if (!page) {
          postMsg({
            type: 'item_done',
            jobId: msg.jobId,
            recordId: item.recordId,
            rowIndex: item.rowIndex,
            label: item.label,
            pageIndex: item.pageIndex,
            ok: false,
            error: `Page index ${item.pageIndex} not found.`,
          });
          continue;
        }

        let photoBmp: ImageBitmap | null = null;
        try {
          if (item.photoBuffer) {
            const photoBlob = new Blob([item.photoBuffer], { type: item.photoMimeType || 'image/jpeg' });
            photoBmp = await createImageBitmap(photoBlob);
          }

          const bgImg = page.background.assetId ? (assetBitmaps.get(page.background.assetId) ?? null) : null;
          const staticMap = new Map<string, DrawableImage>();
          for (const [k, v] of assetBitmaps.entries()) staticMap.set(k, v);

          const warnings = await renderPageToCanvasContext(ctx, width, height, {
            page,
            pageIndex: item.pageIndex,
            physical,
            canonical,
            values: item.values,
            mode: 'export',
            dpi,
            backgroundImage: bgImg,
            staticImages: staticMap,
            photoImage: photoBmp,
            renderQr: async (content, sizePx, opts) =>
              renderQrToOffscreenCanvas(content, sizePx, opts),
          });

          const blob = await canvas.convertToBlob({
            type: mime,
            quality: format === 'jpg' ? jpgQuality : undefined,
          });
          const buffer = await blob.arrayBuffer();

          postMsg(
            {
              type: 'item_done',
              jobId: msg.jobId,
              recordId: item.recordId,
              rowIndex: item.rowIndex,
              label: item.label,
              pageIndex: item.pageIndex,
              ok: true,
              buffer,
              mimeType: mime,
              warnings: warnings.map((w) => w.message),
            },
            [buffer],
          );
        } catch (err) {
          postMsg({
            type: 'item_done',
            jobId: msg.jobId,
            recordId: item.recordId,
            rowIndex: item.rowIndex,
            label: item.label,
            pageIndex: item.pageIndex,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        } finally {
          if (photoBmp) {
            try {
              photoBmp.close();
            } catch {
              // ignore
            }
          }
        }
      }

      // Release worker canvas memory after batch
      canvas.width = 0;
      canvas.height = 0;
      cancelledJobs.delete(msg.jobId);
      postMsg({ type: 'batch_done', jobId: msg.jobId, cancelled });
    }
  } catch (err) {
    postMsg({
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
