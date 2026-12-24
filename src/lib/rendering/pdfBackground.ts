import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

let pdfjsConfigured = false;

async function getPdfJs() {
  const pdfjs = await import('pdfjs-dist');
  if (!pdfjsConfigured) {
    pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    pdfjsConfigured = true;
  }
  return pdfjs;
}

export interface PdfPageInfo {
  pageIndex: number; // 0-based
  widthPt: number;
  heightPt: number;
  widthMm: number;
  heightMm: number;
}

export async function inspectPdfBlob(blob: Blob): Promise<{
  pageCount: number;
  pages: PdfPageInfo[];
}> {
  const pdfjs = await getPdfJs();
  const data = new Uint8Array(await blob.arrayBuffer());
  const task = pdfjs.getDocument({ data });
  const doc = await task.promise;
  try {
    const pages: PdfPageInfo[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const vp = page.getViewport({ scale: 1 });
      pages.push({
        pageIndex: i - 1,
        widthPt: vp.width,
        heightPt: vp.height,
        widthMm: (vp.width / 72) * 25.4,
        heightMm: (vp.height / 72) * 25.4,
      });
      page.cleanup();
    }
    return { pageCount: doc.numPages, pages };
  } finally {
    await doc.destroy();
  }
}

/**
 * Renders a single PDF page to a Blob (PNG) at the desired scale/DPI so that
 * React Konva, Canvas preview, and Web Worker exports share crisp imagery.
 */
export async function renderPdfPageToBlob(
  pdfBlob: Blob,
  pageIndex: number,
  targetDpi = 192,
): Promise<{ blob: Blob; width: number; height: number }> {
  const pdfjs = await getPdfJs();
  const data = new Uint8Array(await pdfBlob.arrayBuffer());
  const task = pdfjs.getDocument({ data });
  const doc = await task.promise;
  try {
    const pageNumber = Math.max(1, Math.min(doc.numPages, pageIndex + 1));
    const page = await doc.getPage(pageNumber);
    const scale = targetDpi / 72;
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize canvas for PDF rendering.');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport }).promise;
    page.cleanup();

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode PDF page image.'))),
        'image/png',
      );
    });
    const width = canvas.width;
    const height = canvas.height;
    // Free canvas memory eagerly
    canvas.width = 0;
    canvas.height = 0;
    return { blob, width, height };
  } finally {
    await doc.destroy();
  }
}

/**
 * Renders a PDF page directly onto an existing canvas context inside a specified rect.
 */
export async function renderPdfPageToCanvas(
  pdfBlob: Blob,
  pageIndex: number,
  targetWidthPx: number,
  targetHeightPx: number,
): Promise<HTMLCanvasElement> {
  const pdfjs = await getPdfJs();
  const data = new Uint8Array(await pdfBlob.arrayBuffer());
  const task = pdfjs.getDocument({ data });
  const doc = await task.promise;
  try {
    const pageNumber = Math.max(1, Math.min(doc.numPages, pageIndex + 1));
    const page = await doc.getPage(pageNumber);
    const baseVp = page.getViewport({ scale: 1 });
    const scale = Math.max(targetWidthPx / baseVp.width, targetHeightPx / baseVp.height);
    const vp = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize canvas for PDF rendering.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    page.cleanup();
    return canvas;
  } finally {
    await doc.destroy();
  }
}
