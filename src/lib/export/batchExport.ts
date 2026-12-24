import type {
  ExportOptions,
  FailedRecordReport,
  GenerationProgress,
} from '../../types/generation';
import type {
  DateFormat,
  StoredAsset,
  TemplateDocument,
} from '../../types/template';
import type {
  FieldMapping,
  PhotoAsset,
  SpreadsheetRecord,
} from '../../types/spreadsheet';
import type { WorkerOutboundMessage } from '../../types/worker';
import { getAssetsByIds } from '../storage/assetRepo';
import { collectTemplateAssetIds } from '../storage/templateRepo';
import { mapRecordValues } from '../spreadsheet/mapping';
import { renderPdfPageToBlob } from '../rendering/pdfBackground';
import { renderPageToBlob, type DrawableImage } from '../rendering/canvasRender';
import { renderQrToCanvas } from '../qr/generate';
import { buildFilename, UniqueFilenameAllocator } from './filename';
import {
  computePrintSheetGrid,
  createPdfContext,
  drawCutMarks,
  generateSingleRecordPdfBytes,
  renderTemplatePageIntoPdfPage,
} from './pdfExport';
import { createId } from '../templates/defaults';

export interface BatchJobInput {
  template: TemplateDocument;
  records: SpreadsheetRecord[];
  mappings: FieldMapping[];
  globalDateFormat: DateFormat;
  photos: PhotoAsset[];
  photoAssignments: Record<string, string>;
  options: ExportOptions;
  onProgress: (progress: GenerationProgress) => void;
  signal: AbortSignal;
}

export interface GeneratedOutputFile {
  filename: string;
  blob: Blob;
}

export interface BatchJobResult {
  files: GeneratedOutputFile[];
  completed: number;
  failed: number;
  failedRecords: FailedRecordReport[];
  cancelled: boolean;
  usedWorker: boolean;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

function recordLabel(values: Record<string, string>, rowIndex: number): string {
  const name = values.full_name || values.name || values.employee_name || '';
  const id = values.student_id || values.employee_id || values.id || '';
  if (name && id) return `${name} (${id})`;
  return name || id || `Row ${rowIndex}`;
}

function buildFailedReportCsv(failed: FailedRecordReport[]): Blob {
  const esc = (s: string) => {
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = ['row_index,record_id,label,reason'];
  for (const f of failed) {
    lines.push([String(f.rowIndex), esc(f.rowId), esc(f.label), esc(f.reason)].join(','));
  }
  return new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
}

async function prepareAssetsForRendering(
  template: TemplateDocument,
  dpi: number,
  forRaster: boolean,
): Promise<{
  assetsById: Map<string, StoredAsset>;
  rasterBackgrounds: Map<number, Blob>;
}> {
  const ids = collectTemplateAssetIds(template);
  const assetsById = await getAssetsByIds(ids);
  const rasterBackgrounds = new Map<number, Blob>();

  if (forRaster) {
    for (let i = 0; i < template.pages.length; i++) {
      const bg = template.pages[i].background;
      if (bg.kind === 'pdf' && bg.assetId) {
        const asset = assetsById.get(bg.assetId);
        if (asset) {
          const { blob } = await renderPdfPageToBlob(asset.blob, bg.pdfPageIndex ?? 0, Math.min(300, Math.max(150, dpi)));
          rasterBackgrounds.set(i, blob);
        }
      } else if (bg.kind === 'image' && bg.assetId) {
        const asset = assetsById.get(bg.assetId);
        if (asset) rasterBackgrounds.set(i, asset.blob);
      }
    }
  }

  return { assetsById, rasterBackgrounds };
}

function canUseOffscreenWorker(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof createImageBitmap === 'function'
  );
}

/**
 * Generates raster outputs (PNG or JPG) via Web Worker chunks when supported,
 * falling back cleanly to chunked main-thread Canvas rendering.
 */
async function renderRasterBatch(
  input: BatchJobInput,
  format: 'png' | 'jpg',
  targetPages: number[],
  onItemBlob: (params: {
    record: SpreadsheetRecord;
    pageIndex: number;
    values: Record<string, string>;
    blob: Blob;
  }) => Promise<void>,
): Promise<{
  completed: number;
  failed: number;
  failedRecords: FailedRecordReport[];
  cancelled: boolean;
  usedWorker: boolean;
}> {
  const { template, records, mappings, globalDateFormat, photos, photoAssignments, options, onProgress, signal } =
    input;
  const photoMap = new Map(photos.map((p) => [p.id, p]));
  const { assetsById, rasterBackgrounds } = await prepareAssetsForRendering(template, options.dpi, true);

  const failedRecords: FailedRecordReport[] = [];
  let completed = 0;
  let failed = 0;
  const total = records.length;
  const chunkSize = options.dpi >= 250 ? 12 : 24;

  // Attempt Web Worker path
  if (canUseOffscreenWorker()) {
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL('../../workers/generation.worker.ts', import.meta.url), {
        type: 'module',
      });

      const workerPages = template.pages.map((p, idx) => ({
        ...p,
        background:
          rasterBackgrounds.has(idx) && p.background.kind === 'pdf'
            ? { ...p.background, kind: 'image' as const, assetId: `__pdf_bg_${idx}` }
            : p.background,
      }));

      const assetTransfers: Array<{ assetId: string; mimeType: string; buffer: ArrayBuffer }> = [];
      const transferables: Transferable[] = [];
      for (const [id, asset] of assetsById.entries()) {
        if (asset.mimeType.includes('pdf') || asset.kind === 'thumbnail') continue;
        const buf = await asset.blob.arrayBuffer();
        assetTransfers.push({ assetId: id, mimeType: asset.mimeType, buffer: buf });
        transferables.push(buf);
      }
      for (const [idx, bgBlob] of rasterBackgrounds.entries()) {
        if (template.pages[idx].background.kind === 'pdf') {
          const buf = await bgBlob.arrayBuffer();
          assetTransfers.push({ assetId: `__pdf_bg_${idx}`, mimeType: bgBlob.type || 'image/png', buffer: buf });
          transferables.push(buf);
        }
      }

      const readyOk = await new Promise<boolean>((resolve) => {
        if (!worker) return resolve(false);
        const timer = setTimeout(() => resolve(false), 6000);
        const onMsg = (ev: MessageEvent<WorkerOutboundMessage>) => {
          if (ev.data.type === 'ready') {
            clearTimeout(timer);
            worker?.removeEventListener('message', onMsg);
            resolve(ev.data.supportsOffscreen);
          } else if (ev.data.type === 'error') {
            clearTimeout(timer);
            worker?.removeEventListener('message', onMsg);
            resolve(false);
          }
        };
        worker.addEventListener('message', onMsg);
        worker.addEventListener('error', () => {
          clearTimeout(timer);
          resolve(false);
        });
        worker.postMessage(
          {
            type: 'init',
            physical: template.physical,
            canonical: template.canonical,
            pages: workerPages,
            dpi: options.dpi,
            format,
            jpgQuality: options.jpgQuality,
            assets: assetTransfers,
          },
          transferables,
        );
      });

      if (readyOk && worker) {
        const recordById = new Map(records.map((r) => [r.id, r]));
        const valuesById = new Map<string, Record<string, string>>();
        for (const r of records) {
          valuesById.set(r.id, mapRecordValues(r.values, mappings, globalDateFormat));
        }

        let cancelled = false;
        const jobId = createId('job');
        const abortHandler = () => {
          cancelled = true;
          worker?.postMessage({ type: 'cancel', jobId });
        };
        signal.addEventListener('abort', abortHandler);

        try {
          for (let start = 0; start < records.length; start += chunkSize) {
            if (signal.aborted || cancelled) {
              cancelled = true;
              break;
            }
            const slice = records.slice(start, start + chunkSize);
            const items: Array<{
              recordId: string;
              rowIndex: number;
              label: string;
              pageIndex: number;
              values: Record<string, string>;
              photoBuffer?: ArrayBuffer;
              photoMimeType?: string;
            }> = [];
            const itemTransfers: Transferable[] = [];

            for (const rec of slice) {
              const vals = valuesById.get(rec.id) ?? {};
              const lbl = recordLabel(vals, rec.rowIndex);
              const assignedPhotoId = photoAssignments[rec.id];
              const photoAsset = assignedPhotoId ? photoMap.get(assignedPhotoId) : undefined;
              for (const pageIdx of targetPages) {
                let photoBuffer: ArrayBuffer | undefined;
                if (photoAsset) {
                  photoBuffer = await photoAsset.blob.arrayBuffer();
                  itemTransfers.push(photoBuffer);
                }
                items.push({
                  recordId: rec.id,
                  rowIndex: rec.rowIndex,
                  label: lbl,
                  pageIndex: pageIdx,
                  values: vals,
                  photoBuffer,
                  photoMimeType: photoAsset?.mimeType,
                });
              }
            }

            const perRecordOk = new Map<string, boolean>();
            const perRecordErr = new Map<string, string>();
            const pendingWrites: Promise<void>[] = [];

            await new Promise<void>((resolve, reject) => {
              const onMsg = (ev: MessageEvent<WorkerOutboundMessage>) => {
                const msg = ev.data;
                if (msg.type === 'item_done' && msg.jobId === jobId) {
                  const rec = recordById.get(msg.recordId);
                  const vals = valuesById.get(msg.recordId) ?? {};
                  if (msg.ok && msg.buffer && rec) {
                    const mime = msg.mimeType || (format === 'jpg' ? 'image/jpeg' : 'image/png');
                    const blob = new Blob([msg.buffer], { type: mime });
                    pendingWrites.push(
                      onItemBlob({ record: rec, pageIndex: msg.pageIndex, values: vals, blob }),
                    );
                    if (!perRecordOk.has(msg.recordId)) perRecordOk.set(msg.recordId, true);
                  } else {
                    perRecordOk.set(msg.recordId, false);
                    perRecordErr.set(msg.recordId, msg.error || 'Render error');
                  }
                  onProgress({
                    phase: 'rendering',
                    current: Math.min(total, completed + perRecordOk.size),
                    total,
                    completed,
                    failed,
                    currentLabel: msg.label,
                    failedRecords: [...failedRecords],
                  });
                } else if (msg.type === 'batch_done' && msg.jobId === jobId) {
                  worker?.removeEventListener('message', onMsg);
                  if (msg.cancelled) cancelled = true;
                  resolve();
                } else if (msg.type === 'error') {
                  worker?.removeEventListener('message', onMsg);
                  reject(new Error(msg.message));
                }
              };
              worker?.addEventListener('message', onMsg);
              worker?.postMessage({ type: 'render_batch', jobId, items }, itemTransfers);
            });

            await Promise.all(pendingWrites);

            for (const rec of slice) {
              if (!perRecordOk.has(rec.id)) continue;
              const ok = perRecordOk.get(rec.id);
              if (ok) {
                completed += 1;
              } else {
                failed += 1;
                failedRecords.push({
                  rowIndex: rec.rowIndex,
                  rowId: rec.id,
                  label: recordLabel(valuesById.get(rec.id) ?? {}, rec.rowIndex),
                  reason: perRecordErr.get(rec.id) || 'Unknown rendering error',
                });
              }
            }

            onProgress({
              phase: 'rendering',
              current: Math.min(total, completed + failed),
              total,
              completed,
              failed,
              currentLabel: slice[slice.length - 1]
                ? recordLabel(valuesById.get(slice[slice.length - 1].id) ?? {}, slice[slice.length - 1].rowIndex)
                : '',
              failedRecords: [...failedRecords],
            });
          }

          return { completed, failed, failedRecords, cancelled, usedWorker: true };
        } finally {
          signal.removeEventListener('abort', abortHandler);
          worker.terminate();
        }
      }
      worker?.terminate();
    } catch {
      worker?.terminate();
      // Fall through cleanly to main-thread fallback
    }
  }

  // Main-thread chunked Canvas fallback
  const bgBitmaps = new Map<number, DrawableImage>();
  const staticImages = new Map<string, DrawableImage>();

  const decodeDrawable = async (blob: Blob): Promise<DrawableImage> => {
    if (typeof createImageBitmap === 'function') {
      return createImageBitmap(blob);
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Failed to decode image.'));
      };
      img.src = url;
    });
  };

  try {
    for (const [idx, bgBlob] of rasterBackgrounds.entries()) {
      bgBitmaps.set(idx, await decodeDrawable(bgBlob));
    }
    for (const [id, asset] of assetsById.entries()) {
      if (asset.kind === 'static_image') {
        staticImages.set(id, await decodeDrawable(asset.blob));
      }
    }

    let cancelled = false;
    for (let i = 0; i < records.length; i++) {
      if (signal.aborted) {
        cancelled = true;
        break;
      }
      const rec = records[i];
      const vals = mapRecordValues(rec.values, mappings, globalDateFormat);
      const lbl = recordLabel(vals, rec.rowIndex);
      const assignedPhotoId = photoAssignments[rec.id];
      const photoAsset = assignedPhotoId ? photoMap.get(assignedPhotoId) : undefined;
      let photoImg: DrawableImage | null = null;

      try {
        if (photoAsset) photoImg = await decodeDrawable(photoAsset.blob);
        for (const pageIdx of targetPages) {
          const { blob } = await renderPageToBlob(
            {
              page: template.pages[pageIdx],
              pageIndex: pageIdx,
              physical: template.physical,
              canonical: template.canonical,
              values: vals,
              mode: 'export',
              dpi: options.dpi,
              backgroundImage: bgBitmaps.get(pageIdx) ?? null,
              staticImages,
              photoImage: photoImg,
              renderQr: async (content, sizePx, opts) => renderQrToCanvas(content, sizePx, opts),
            },
            format,
            options.jpgQuality,
          );
          await onItemBlob({ record: rec, pageIndex: pageIdx, values: vals, blob });
        }
        completed += 1;
      } catch (err) {
        failed += 1;
        failedRecords.push({
          rowIndex: rec.rowIndex,
          rowId: rec.id,
          label: lbl,
          reason: err instanceof Error ? err.message : String(err),
        });
      } finally {
        if (photoImg && 'close' in photoImg && typeof photoImg.close === 'function') {
          photoImg.close();
        }
      }

      onProgress({
        phase: 'rendering',
        current: i + 1,
        total,
        completed,
        failed,
        currentLabel: lbl,
        failedRecords: [...failedRecords],
      });

      // Yield periodically so UI progress & cancel button remain responsive
      if (i % 2 === 1) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    return { completed, failed, failedRecords, cancelled, usedWorker: false };
  } finally {
    for (const img of bgBitmaps.values()) {
      if ('close' in img && typeof img.close === 'function') img.close();
    }
    for (const img of staticImages.values()) {
      if ('close' in img && typeof img.close === 'function') img.close();
    }
  }
}

export async function runBulkGenerationJob(input: BatchJobInput): Promise<BatchJobResult> {
  const { template, records, mappings, globalDateFormat, photos, photoAssignments, options, onProgress, signal } =
    input;
  const activeRecords = records.filter((r) => !r.excluded);
  if (activeRecords.length === 0) {
    throw new Error('No recipient records selected for generation.');
  }

  onProgress({
    phase: 'preparing',
    current: 0,
    total: activeRecords.length,
    completed: 0,
    failed: 0,
    currentLabel: 'Preparing assets…',
    failedRecords: [],
  });

  const targetPages = options.includeAllPages
    ? template.pages.map((_, idx) => idx)
    : [0];
  const allocator = new UniqueFilenameAllocator();
  const photoMap = new Map(photos.map((p) => [p.id, p]));
  const files: GeneratedOutputFile[] = [];

  // Mode 1: Combined PDF
  if (options.mode === 'combined_pdf') {
    const { assetsById } = await prepareAssetsForRendering(template, options.dpi, false);
    const failedRecords: FailedRecordReport[] = [];
    let completed = 0;
    let failed = 0;
    let cancelled = false;
    const splitSize = options.splitSize > 0 ? options.splitSize : activeRecords.length;
    const totalParts = Math.ceil(activeRecords.length / splitSize);

    for (let part = 0; part < totalParts; part++) {
      if (signal.aborted) {
        cancelled = true;
        break;
      }
      const chunk = activeRecords.slice(part * splitSize, (part + 1) * splitSize);
      const ctx = await createPdfContext(template);

      for (let i = 0; i < chunk.length; i++) {
        if (signal.aborted) {
          cancelled = true;
          break;
        }
        const rec = chunk[i];
        const vals = mapRecordValues(rec.values, mappings, globalDateFormat);
        const lbl = recordLabel(vals, rec.rowIndex);
        const assignedPhotoId = photoAssignments[rec.id];
        const photoBlob = assignedPhotoId ? (photoMap.get(assignedPhotoId)?.blob ?? null) : null;

        try {
          for (const pageIdx of targetPages) {
            const pdfPage = ctx.pdfDoc.addPage([ctx.pageWPt, ctx.pageHPt]);
            await renderTemplatePageIntoPdfPage(
              ctx.pdfDoc,
              pdfPage,
              template.pages[pageIdx],
              template.physical,
              template.canonical,
              vals,
              { byId: assetsById },
              photoBlob,
              ctx.fonts,
              {
                dpi: options.dpi,
                pdfTextMode: options.pdfTextMode,
                embeddedImageCache: ctx.embeddedImageCache,
                embeddedPdfCache: ctx.embeddedPdfCache,
              },
            );
          }
          completed += 1;
        } catch (err) {
          failed += 1;
          failedRecords.push({
            rowIndex: rec.rowIndex,
            rowId: rec.id,
            label: lbl,
            reason: err instanceof Error ? err.message : String(err),
          });
        }

        onProgress({
          phase: 'rendering',
          current: part * splitSize + i + 1,
          total: activeRecords.length,
          completed,
          failed,
          currentLabel: lbl,
          failedRecords: [...failedRecords],
        });

        if (i % 2 === 1) await new Promise((r) => setTimeout(r, 0));
      }

      onProgress({
        phase: 'packaging',
        current: completed + failed,
        total: activeRecords.length,
        completed,
        failed,
        currentLabel: totalParts > 1 ? `Saving PDF part ${part + 1} of ${totalParts}…` : 'Saving combined PDF…',
        failedRecords: [...failedRecords],
      });

      const bytes = await ctx.pdfDoc.save();
      const baseName = `${template.name.replace(/[<>:"/\\|?*]+/g, '_').replace(/\s+/g, '_')}`;
      const filename =
        totalParts > 1 ? `${baseName}_part_${part + 1}_of_${totalParts}.pdf` : `${baseName}_batch.pdf`;
      files.push({ filename: allocator.allocate(filename), blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }) });
    }

    if (options.includeFailedReport && failedRecords.length > 0) {
      files.push({ filename: 'failed_records.csv', blob: buildFailedReportCsv(failedRecords) });
    }

    return { files, completed, failed, failedRecords, cancelled, usedWorker: false };
  }

  // Mode 2: Multi-card Print Sheet PDF (preserves exact physical dimensions, never scales silently)
  if (options.mode === 'print_sheet_pdf') {
    const grid = computePrintSheetGrid(template.physical, options.printSheet);
    if (grid.perSheet <= 0) {
      throw new Error(
        'Card dimensions plus margins exceed the selected print sheet size. Choose a larger sheet or reduce margins.',
      );
    }

    const { assetsById } = await prepareAssetsForRendering(template, options.dpi, false);
    const ctx = await createPdfContext(template);
    const failedRecords: FailedRecordReport[] = [];
    let completed = 0;
    let failed = 0;
    let cancelled = false;
    const hasBack = template.pages.length > 1;
    const fbMode = options.printSheet.frontBackMode;

    const placeCardsOnSheet = async (
      sheetPage: import('pdf-lib').PDFPage,
      sheetRecords: SpreadsheetRecord[],
      pageIndex: number,
      mirrorHorizontal: boolean,
    ) => {
      for (let slot = 0; slot < sheetRecords.length; slot++) {
        const rec = sheetRecords[slot];
        const col = slot % grid.cols;
        const row = Math.floor(slot / grid.cols);
        const visualCol = mirrorHorizontal ? grid.cols - 1 - col : col;
        const offsetXPt = grid.marginPt + visualCol * (grid.cardWPt + grid.gapXPt);
        const offsetYPt =
          grid.sheetHeightPt - grid.marginPt - (row + 1) * grid.cardHPt - row * grid.gapYPt;

        const vals = mapRecordValues(rec.values, mappings, globalDateFormat);
        const assignedPhotoId = photoAssignments[rec.id];
        const photoBlob = assignedPhotoId ? (photoMap.get(assignedPhotoId)?.blob ?? null) : null;

        await renderTemplatePageIntoPdfPage(
          ctx.pdfDoc,
          sheetPage,
          template.pages[pageIndex],
          template.physical,
          template.canonical,
          vals,
          { byId: assetsById },
          photoBlob,
          ctx.fonts,
          {
            dpi: options.dpi,
            pdfTextMode: options.pdfTextMode,
            offsetXPt,
            offsetYPt,
            embeddedImageCache: ctx.embeddedImageCache,
            embeddedPdfCache: ctx.embeddedPdfCache,
          },
        );
        if (options.printSheet.cutMarks) {
          await drawCutMarks(sheetPage, offsetXPt, offsetYPt, grid.cardWPt, grid.cardHPt);
        }
      }
    };

    for (let start = 0; start < activeRecords.length; start += grid.perSheet) {
      if (signal.aborted) {
        cancelled = true;
        break;
      }
      const slice = activeRecords.slice(start, start + grid.perSheet);
      try {
        if (fbMode === 'back_only' && hasBack) {
          const sheet = ctx.pdfDoc.addPage([grid.sheetWidthPt, grid.sheetHeightPt]);
          await placeCardsOnSheet(sheet, slice, 1, false);
        } else {
          const frontSheet = ctx.pdfDoc.addPage([grid.sheetWidthPt, grid.sheetHeightPt]);
          await placeCardsOnSheet(frontSheet, slice, 0, false);
          if (hasBack && (fbMode === 'duplex_sheets' || fbMode === 'interleaved')) {
            const backSheet = ctx.pdfDoc.addPage([grid.sheetWidthPt, grid.sheetHeightPt]);
            // Mirror columns on back sheet for long-edge duplex printing alignment
            await placeCardsOnSheet(backSheet, slice, 1, fbMode === 'duplex_sheets');
          }
        }
        completed += slice.length;
      } catch (err) {
        failed += slice.length;
        for (const rec of slice) {
          failedRecords.push({
            rowIndex: rec.rowIndex,
            rowId: rec.id,
            label: recordLabel(rec.values, rec.rowIndex),
            reason: err instanceof Error ? err.message : String(err),
          });
        }
      }

      onProgress({
        phase: 'rendering',
        current: Math.min(activeRecords.length, start + slice.length),
        total: activeRecords.length,
        completed,
        failed,
        currentLabel: `Sheet ${Math.floor(start / grid.perSheet) + 1}`,
        failedRecords: [...failedRecords],
      });
      await new Promise((r) => setTimeout(r, 0));
    }

    onProgress({
      phase: 'packaging',
      current: completed + failed,
      total: activeRecords.length,
      completed,
      failed,
      currentLabel: 'Saving print-sheet PDF…',
      failedRecords: [...failedRecords],
    });
    const bytes = await ctx.pdfDoc.save();
    const baseName = `${template.name.replace(/[<>:"/\\|?*]+/g, '_').replace(/\s+/g, '_')}`;
    files.push({
      filename: allocator.allocate(`${baseName}_print_sheet.pdf`),
      blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }),
    });
    if (options.includeFailedReport && failedRecords.length > 0) {
      files.push({ filename: 'failed_records.csv', blob: buildFailedReportCsv(failedRecords) });
    }
    return { files, completed, failed, failedRecords, cancelled, usedWorker: false };
  }

  // Mode 3: ZIP of PDFs
  if (options.mode === 'zip_pdf') {
    const { default: JSZip } = await import('jszip');
    const { assetsById } = await prepareAssetsForRendering(template, options.dpi, false);
    const failedRecords: FailedRecordReport[] = [];
    let completed = 0;
    let failed = 0;
    let cancelled = false;
    const splitSize = options.splitSize > 0 ? options.splitSize : activeRecords.length;
    const totalParts = Math.ceil(activeRecords.length / splitSize);
    const baseName = `${template.name.replace(/[<>:"/\\|?*]+/g, '_').replace(/\s+/g, '_')}`;

    for (let part = 0; part < totalParts; part++) {
      if (signal.aborted) {
        cancelled = true;
        break;
      }
      const chunk = activeRecords.slice(part * splitSize, (part + 1) * splitSize);
      const zip = new JSZip();

      for (let i = 0; i < chunk.length; i++) {
        if (signal.aborted) {
          cancelled = true;
          break;
        }
        const rec = chunk[i];
        const vals = mapRecordValues(rec.values, mappings, globalDateFormat);
        const lbl = recordLabel(vals, rec.rowIndex);
        const assignedPhotoId = photoAssignments[rec.id];
        const photoBlob = assignedPhotoId ? (photoMap.get(assignedPhotoId)?.blob ?? null) : null;

        try {
          const pdfBytes = await generateSingleRecordPdfBytes(
            template,
            vals,
            { byId: assetsById },
            photoBlob,
            {
              dpi: options.dpi,
              pdfTextMode: options.pdfTextMode,
              includeAllPages: options.includeAllPages,
            },
          );
          const name = allocator.allocate(buildFilename(options.filenamePattern, vals, rec.rowIndex, 'pdf'));
          zip.file(name, pdfBytes);
          completed += 1;
        } catch (err) {
          failed += 1;
          failedRecords.push({
            rowIndex: rec.rowIndex,
            rowId: rec.id,
            label: lbl,
            reason: err instanceof Error ? err.message : String(err),
          });
        }

        onProgress({
          phase: 'rendering',
          current: part * splitSize + i + 1,
          total: activeRecords.length,
          completed,
          failed,
          currentLabel: lbl,
          failedRecords: [...failedRecords],
        });

        if (i % 2 === 1) await new Promise((r) => setTimeout(r, 0));
      }

      if (part === totalParts - 1 && options.includeFailedReport && failedRecords.length > 0) {
        zip.file('failed_records.csv', buildFailedReportCsv(failedRecords));
      }

      onProgress({
        phase: 'packaging',
        current: completed + failed,
        total: activeRecords.length,
        completed,
        failed,
        currentLabel: totalParts > 1 ? `Compressing ZIP part ${part + 1} of ${totalParts}…` : 'Compressing ZIP archive…',
        failedRecords: [...failedRecords],
      });

      const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 5 } });
      const zipName =
        totalParts > 1 ? `${baseName}_pdf_part_${part + 1}_of_${totalParts}.zip` : `${baseName}_pdfs.zip`;
      files.push({ filename: zipName, blob: zipBlob });
    }

    return { files, completed, failed, failedRecords, cancelled, usedWorker: false };
  }

  // Mode 4: Individual files (PNG/JPG/PDF)
  if (options.mode === 'individual') {
    const fmt = options.individualFormat;
    if (fmt === 'pdf') {
      const { assetsById } = await prepareAssetsForRendering(template, options.dpi, false);
      const failedRecords: FailedRecordReport[] = [];
      let completed = 0;
      let failed = 0;
      let cancelled = false;
      for (let i = 0; i < activeRecords.length; i++) {
        if (signal.aborted) {
          cancelled = true;
          break;
        }
        const rec = activeRecords[i];
        const vals = mapRecordValues(rec.values, mappings, globalDateFormat);
        const lbl = recordLabel(vals, rec.rowIndex);
        const assignedPhotoId = photoAssignments[rec.id];
        const photoBlob = assignedPhotoId ? (photoMap.get(assignedPhotoId)?.blob ?? null) : null;
        try {
          const bytes = await generateSingleRecordPdfBytes(template, vals, { byId: assetsById }, photoBlob, {
            dpi: options.dpi,
            pdfTextMode: options.pdfTextMode,
            includeAllPages: options.includeAllPages,
          });
          const name = allocator.allocate(buildFilename(options.filenamePattern, vals, rec.rowIndex, 'pdf'));
          files.push({ filename: name, blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }) });
          completed += 1;
        } catch (err) {
          failed += 1;
          failedRecords.push({
            rowIndex: rec.rowIndex,
            rowId: rec.id,
            label: lbl,
            reason: err instanceof Error ? err.message : String(err),
          });
        }
        onProgress({
          phase: 'rendering',
          current: i + 1,
          total: activeRecords.length,
          completed,
          failed,
          currentLabel: lbl,
          failedRecords: [...failedRecords],
        });
      }
      return { files, completed, failed, failedRecords, cancelled, usedWorker: false };
    }

    const res = await renderRasterBatch(
      { ...input, records: activeRecords },
      fmt,
      targetPages,
      async ({ record, pageIndex, values, blob }) => {
        const suffix = targetPages.length > 1 ? template.pages[pageIndex].label : undefined;
        const name = allocator.allocate(buildFilename(options.filenamePattern, values, record.rowIndex, fmt, suffix));
        files.push({ filename: name, blob });
      },
    );
    return { files, ...res };
  }

  // Mode 5: ZIP of PNG or JPG (uses Web Worker when available!)
  const fmt = options.mode === 'zip_jpg' ? 'jpg' : 'png';
  const { default: JSZip } = await import('jszip');
  const splitSize = options.splitSize > 0 ? options.splitSize : activeRecords.length;
  const totalParts = Math.ceil(activeRecords.length / splitSize);
  const baseName = `${template.name.replace(/[<>:"/\\|?*]+/g, '_').replace(/\s+/g, '_')}`;
  const allFailed: FailedRecordReport[] = [];
  let totalCompleted = 0;
  let totalFailed = 0;
  let cancelled = false;
  let usedWorker = false;

  for (let part = 0; part < totalParts; part++) {
    if (signal.aborted) {
      cancelled = true;
      break;
    }
    const chunk = activeRecords.slice(part * splitSize, (part + 1) * splitSize);
    const zip = new JSZip();

    const res = await renderRasterBatch(
      {
        ...input,
        records: chunk,
        onProgress: (p) => {
          onProgress({
            ...p,
            current: part * splitSize + p.current,
            total: activeRecords.length,
            completed: totalCompleted + p.completed,
            failed: totalFailed + p.failed,
            failedRecords: [...allFailed, ...p.failedRecords],
          });
        },
      },
      fmt,
      targetPages,
      async ({ record, pageIndex, values, blob }) => {
        const suffix = targetPages.length > 1 ? template.pages[pageIndex].label : undefined;
        const name = allocator.allocate(buildFilename(options.filenamePattern, values, record.rowIndex, fmt, suffix));
        zip.file(name, blob);
      },
    );

    totalCompleted += res.completed;
    totalFailed += res.failed;
    allFailed.push(...res.failedRecords);
    if (res.usedWorker) usedWorker = true;
    if (res.cancelled) cancelled = true;

    if (part === totalParts - 1 && options.includeFailedReport && allFailed.length > 0) {
      zip.file('failed_records.csv', buildFailedReportCsv(allFailed));
    }

    onProgress({
      phase: 'packaging',
      current: totalCompleted + totalFailed,
      total: activeRecords.length,
      completed: totalCompleted,
      failed: totalFailed,
      currentLabel: totalParts > 1 ? `Compressing ZIP part ${part + 1} of ${totalParts}…` : 'Compressing ZIP archive…',
      failedRecords: [...allFailed],
    });

    const zipBlob = await zip.generateAsync({
      type: 'blob',
      compression: fmt === 'jpg' ? 'STORE' : 'DEFLATE',
      compressionOptions: { level: 4 },
    });
    const zipName =
      totalParts > 1 ? `${baseName}_${fmt}_part_${part + 1}_of_${totalParts}.zip` : `${baseName}_${fmt}s.zip`;
    files.push({ filename: zipName, blob: zipBlob });

    if (cancelled) break;
  }

  return {
    files,
    completed: totalCompleted,
    failed: totalFailed,
    failedRecords: allFailed,
    cancelled,
    usedWorker,
  };
}
