import { errorMessage } from '../format.js';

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
   * Fetch bytes into a Blob (web / archive extract / small files).
   * Prefer `remote` on desktop for DAV files.
   */
  load?: (onProgress: (pct: number) => void, signal: AbortSignal) => Promise<Blob>;
  /**
   * Desktop: stream URL → Save dialog path in Rust (no JS buffer).
   */
  remote?: {
    url: string;
    headers: Record<string, string>;
  };
}

let seq = 0;
export function nextDownloadId(): string {
  seq += 1;
  return `dl-${Date.now()}-${seq}`;
}

/**
 * Read a `Response` body with optional Content-Length progress.
 * Caps at 99 until the caller marks save complete.
 */
export async function blobFromResponse(
  res: Response,
  onProgress: (pct: number) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total) {
    const blob = await res.blob();
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    onProgress(99);
    return blob;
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
      onProgress(Math.min(99, Math.round((received / total) * 99)));
    }
  }
  onProgress(99);
  return new Blob(chunks as BlobPart[]);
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
