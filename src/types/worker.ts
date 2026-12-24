import type { TemplatePage, PhysicalDimensions, CanonicalDimensions } from './template';

export interface WorkerAssetTransfer {
  assetId: string;
  mimeType: string;
  buffer: ArrayBuffer;
}

export interface WorkerInitMessage {
  type: 'init';
  physical: PhysicalDimensions;
  canonical: CanonicalDimensions;
  pages: TemplatePage[];
  dpi: number;
  format: 'png' | 'jpg';
  jpgQuality: number;
  assets: WorkerAssetTransfer[];
}

export interface WorkerRenderBatchMessage {
  type: 'render_batch';
  jobId: string;
  items: Array<{
    recordId: string;
    rowIndex: number;
    label: string;
    pageIndex: number;
    values: Record<string, string>;
    photoBuffer?: ArrayBuffer;
    photoMimeType?: string;
  }>;
}

export interface WorkerCancelMessage {
  type: 'cancel';
  jobId: string;
}

export type WorkerInboundMessage = WorkerInitMessage | WorkerRenderBatchMessage | WorkerCancelMessage;

export interface WorkerReadyResponse {
  type: 'ready';
  supportsOffscreen: boolean;
}

export interface WorkerItemResultResponse {
  type: 'item_done';
  jobId: string;
  recordId: string;
  rowIndex: number;
  label: string;
  pageIndex: number;
  ok: boolean;
  buffer?: ArrayBuffer;
  mimeType?: string;
  error?: string;
  warnings?: string[];
}

export interface WorkerBatchDoneResponse {
  type: 'batch_done';
  jobId: string;
  cancelled: boolean;
}

export interface WorkerErrorResponse {
  type: 'error';
  message: string;
}

export type WorkerOutboundMessage =
  | WorkerReadyResponse
  | WorkerItemResultResponse
  | WorkerBatchDoneResponse
  | WorkerErrorResponse;
