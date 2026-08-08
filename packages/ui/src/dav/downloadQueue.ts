import { formatBytes } from '@webdav-client/core';
import { t } from '../i18n/index.js';
import { errorMessage } from '../format.js';
import { getRuntimeLimits } from '../limits/runtimeLimits.js';

/** Hard cap for any JS Blob download path (archives / last-resort fallback). */
export function getMaxBlobDownloadBytes(): number {
  return getRuntimeLimits().downloadBlobBytes;
}

/** @deprecated use getMaxBlobDownloadBytes() */
export const MAX_BLOB_DOWNLOAD_BYTES = 256 * 1024 * 1024;

export type DownloadStatus = 'wait' | 'downloading' | 'saving' | 'done' | 'failed' | 'canceled';

export interface DownloadRow {
  id: string;
  name: string;
  status: DownloadStatus;
  /** 0–100 while fetching / saving. */
  progress: number;
  error?: string;
  /** Epoch ms when download started. */
  startedAt?: number;
}

export interface DownloadSource {
  name: string;
  /**
   * Fetch bytes into a Blob (archive extract / tiny fallback only).
   * Prefer `remote` for DAV files.
   */
  load?: (onProgress: (pct: number) => void, signal: AbortSignal) => Promise<Blob>;
  /**
   * Stream URL → disk (desktop Rust / web FS Access / browser download manager).
   */
  remote?: {
    url: string;
    headers: Record<string, string>;
  };
  /** Known size for Blob-path size gates (archive entries). */
  knownSize?: number | null;
  /**
   * When false, Retry always restarts from byte 0 (folder ZIP streams, etc.).
   * Default true for `remote` downloads.
   */
  resumable?: boolean;
}

let seq = 0;
export function nextDownloadId(): string {
  seq += 1;
  return `dl-${Date.now()}-${seq}`;
}

/**
 * Read a `Response` body with optional Content-Length progress.
 * Caps at 99 until the caller marks save complete.
 * Enforces runtime download blob cap.
 */
export async function blobFromResponse(
  res: Response,
  onProgress: (pct: number) => void,
  signal?: AbortSignal,
  maxBytes = getMaxBlobDownloadBytes(),
): Promise<Blob> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const total = Number(res.headers.get('content-length')) || 0;
  if (total > maxBytes) {
    try {
      await res.body?.cancel();
    } catch {
      /* ignore */
    }
    throw new Error(
      t('File is too large to download in the browser (%s).', formatBytes(total)),
    );
  }
  if (!res.body || !total) {
    const reader = res.body?.getReader();
    if (!reader) {
      const blob = await res.blob();
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (blob.size > maxBytes) {
        throw new Error(
          t('File is too large to download in the browser (%s).', formatBytes(blob.size)),
        );
      }
      onProgress(99);
      return blob;
    }
    const chunks: Uint8Array[] = [];
    let received = 0;
    for (;;) {
      if (signal?.aborted) {
        try {
          await reader.cancel();
        } catch {
          /* ignore */
        }
        throw new DOMException('Aborted', 'AbortError');
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        received += value.byteLength;
        if (received > maxBytes) {
          try {
            await reader.cancel();
          } catch {
            /* ignore */
          }
          throw new Error(
            t(
              'File is too large to download in the browser (%s).',
              formatBytes(received),
            ),
          );
        }
        chunks.push(value);
        onProgress(Math.min(95, 1 + Math.floor(received / (512 * 1024))));
      }
    }
    onProgress(99);
    return new Blob(chunks as BlobPart[]);
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    if (signal?.aborted) {
      try {
        await reader.cancel();
      } catch {
        /* ignore */
      }
      throw new DOMException('Aborted', 'AbortError');
    }
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      received += value.byteLength;
      if (received > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          /* ignore */
        }
        throw new Error(
          t(
            'File is too large to download in the browser (%s).',
            formatBytes(received),
          ),
        );
      }
      onProgress(Math.min(99, Math.round((received / total) * 99)));
    }
  }
  onProgress(99);
  return new Blob(chunks as BlobPart[]);
}

export function assertBlobDownloadSize(size: number | null | undefined): void {
  const max = getMaxBlobDownloadBytes();
  if (size != null && size > max) {
    throw new Error(
      t('File is too large to download in the browser (%s).', formatBytes(size)),
    );
  }
}

export function isAbortError(e: unknown): boolean {
  return (
    (e instanceof DOMException && e.name === 'AbortError') ||
    (e instanceof Error && e.name === 'AbortError')
  );
}

export function downloadErrorMessage(e: unknown): string {
  if (isAbortError(e)) return '';
  return errorMessage(e);
}
