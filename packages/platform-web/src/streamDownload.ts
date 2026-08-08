/**
 * Stream a remote URL to a user-picked file (File System Access API),
 * or fall back to the browser's native download manager (zero JS buffer).
 * Supports HTTP Range resume when `fileHandle` + `resumeFrom` are provided.
 */

import type { DownloadToFileResult } from '@webdav-client/platform-api';
import { canUseSaveFilePicker } from './envDetect.js';

function toBlob(data: Blob | ArrayBuffer | Uint8Array): Blob {
  if (data instanceof Blob) return data;
  if (data instanceof ArrayBuffer) return new Blob([data]);
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  return new Blob([copy]);
}

/** Trigger the browser download UI for a same-origin / cookie-auth URL. */
export function triggerBrowserDownload(url: string, fileName: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function parseTotalFromContentRange(header: string | null): number | null {
  if (!header) return null;
  const m = /\/(\d+)\s*$/.exec(header);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Chromium desktop: showSaveFilePicker + pipe fetch body to disk (progress + abort).
 * Android WebView / Safari / no picker: native `<a download>` (cookie / same-origin).
 * Resume: reuse `fileHandle`, seek to `resumeFrom`, send `Range: bytes={n}-`.
 */
export async function streamOrBrowserDownload(options: {
  url: string;
  headers: Record<string, string>;
  fileName: string;
  signal?: AbortSignal;
  onProgress?: (pct: number) => void;
  fileHandle?: FileSystemFileHandle;
  resumeFrom?: number;
}): Promise<DownloadToFileResult> {
  const { url, fileName, signal, onProgress } = options;
  let resumeFrom = Math.max(0, Math.floor(options.resumeFrom ?? 0));
  if (signal?.aborted) {
    return { ok: false, canceled: true, bytesWritten: resumeFrom };
  }

  if (canUseSaveFilePicker()) {
    try {
      let handle = options.fileHandle;
      if (!handle) {
        const showSaveFilePicker = (
          window as unknown as {
            showSaveFilePicker: (opts: {
              suggestedName?: string;
            }) => Promise<FileSystemFileHandle>;
          }
        ).showSaveFilePicker;
        handle = await showSaveFilePicker({ suggestedName: fileName });
        resumeFrom = 0;
      }
      if (signal?.aborted) {
        return { ok: false, canceled: true, bytesWritten: resumeFrom, fileHandle: handle };
      }

      const headers: Record<string, string> = { ...options.headers };
      if (resumeFrom > 0) {
        headers.Range = `bytes=${resumeFrom}-`;
      }

      // keepExistingData so a failed attempt can be continued; seek before write.
      const writable = await handle.createWritable({
        keepExistingData: resumeFrom > 0,
      });
      let received = resumeFrom;
      let totalBytes: number | null = null;
      let committed = false;

      const commitPartial = async () => {
        if (committed) return;
        committed = true;
        try {
          await writable.close();
        } catch {
          try {
            await writable.abort();
          } catch {
            /* ignore */
          }
        }
      };

      const discardPartial = async () => {
        if (committed) return;
        committed = true;
        try {
          await writable.abort();
        } catch {
          /* ignore */
        }
      };

      try {
        if (resumeFrom > 0) {
          await writable.seek(resumeFrom);
        }

        const resp = await fetch(url, {
          method: 'GET',
          headers,
          cache: 'no-store',
          signal,
        });

        // Server ignored Range → restart from byte 0.
        if (resumeFrom > 0 && resp.status === 200) {
          await discardPartial();
          const fresh = await handle.createWritable({ keepExistingData: false });
          return await pipeResponseToWritable({
            resp,
            writable: fresh,
            handle,
            resumeFrom: 0,
            signal,
            onProgress,
          });
        }

        if (resumeFrom > 0 && resp.status === 416) {
          await discardPartial();
          return {
            ok: true,
            bytesWritten: resumeFrom,
            totalBytes: resumeFrom,
            fileHandle: handle,
          };
        }

        if (!resp.ok && resp.status !== 206) {
          await commitPartial();
          return {
            ok: false,
            bytesWritten: received,
            fileHandle: handle,
            error: `HTTP ${resp.status}`,
          };
        }

        const fromRange = parseTotalFromContentRange(resp.headers.get('Content-Range'));
        const len = Number(resp.headers.get('Content-Length')) || 0;
        if (fromRange != null) totalBytes = fromRange;
        else if (len > 0) totalBytes = resumeFrom + len;

        const reader = resp.body?.getReader();
        if (!reader) {
          const buf = new Uint8Array(await resp.arrayBuffer());
          if (signal?.aborted) {
            await discardPartial();
            return { ok: false, canceled: true, bytesWritten: received, fileHandle: handle };
          }
          await writable.write(buf);
          received += buf.byteLength;
          await commitPartial();
          onProgress?.(100);
          return {
            ok: true,
            bytesWritten: received,
            totalBytes: totalBytes ?? received,
            fileHandle: handle,
          };
        }

        for (;;) {
          if (signal?.aborted) {
            try {
              await reader.cancel();
            } catch {
              /* ignore */
            }
            // Keep bytes already on disk for a later Retry.
            await commitPartial();
            return {
              ok: false,
              canceled: true,
              bytesWritten: received,
              totalBytes,
              fileHandle: handle,
            };
          }
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            await writable.write(value);
            received += value.byteLength;
            if (totalBytes && totalBytes > 0) {
              onProgress?.(Math.min(99, Math.round((received / totalBytes) * 99)));
            } else {
              onProgress?.(Math.min(95, 1 + Math.floor(received / (1024 * 1024))));
            }
          }
        }
        await commitPartial();
        onProgress?.(100);
        return {
          ok: true,
          bytesWritten: received,
          totalBytes: totalBytes ?? received,
          fileHandle: handle,
        };
      } catch (e) {
        await commitPartial();
        if (
          (e instanceof DOMException && e.name === 'AbortError') ||
          (e instanceof Error && e.name === 'AbortError') ||
          signal?.aborted
        ) {
          return {
            ok: false,
            canceled: true,
            bytesWritten: received,
            totalBytes,
            fileHandle: handle,
          };
        }
        return {
          ok: false,
          bytesWritten: received,
          totalBytes,
          fileHandle: handle,
          error: e instanceof Error ? e.message : String(e),
        };
      }
    } catch (e) {
      // User dismissed the save picker.
      if (
        (e instanceof DOMException && e.name === 'AbortError') ||
        (e instanceof Error && e.name === 'AbortError')
      ) {
        return { ok: false, canceled: true, bytesWritten: 0 };
      }
      // Picker unavailable / failed — fall through to browser download.
    }
  }

  // Native download manager: no Range resume (browser owns the transfer).
  triggerBrowserDownload(url, fileName);
  onProgress?.(100);
  return { ok: true, bytesWritten: 0, totalBytes: null };
}

async function pipeResponseToWritable(opts: {
  resp: Response;
  writable: FileSystemWritableFileStream;
  handle: FileSystemFileHandle;
  resumeFrom: number;
  signal?: AbortSignal;
  onProgress?: (pct: number) => void;
}): Promise<DownloadToFileResult> {
  const { resp, writable, handle, signal, onProgress } = opts;
  let received = opts.resumeFrom;
  let committed = false;
  const commit = async () => {
    if (committed) return;
    committed = true;
    try {
      await writable.close();
    } catch {
      try {
        await writable.abort();
      } catch {
        /* ignore */
      }
    }
  };

  try {
    if (!resp.ok) {
      await commit();
      return {
        ok: false,
        bytesWritten: received,
        fileHandle: handle,
        error: `HTTP ${resp.status}`,
      };
    }
    const len = Number(resp.headers.get('Content-Length')) || 0;
    const totalBytes = len > 0 ? len : null;
    const reader = resp.body?.getReader();
    if (!reader) {
      const buf = new Uint8Array(await resp.arrayBuffer());
      await writable.write(buf);
      received = buf.byteLength;
      await commit();
      onProgress?.(100);
      return { ok: true, bytesWritten: received, totalBytes: totalBytes ?? received, fileHandle: handle };
    }
    for (;;) {
      if (signal?.aborted) {
        try {
          await reader.cancel();
        } catch {
          /* ignore */
        }
        await commit();
        return {
          ok: false,
          canceled: true,
          bytesWritten: received,
          totalBytes,
          fileHandle: handle,
        };
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        await writable.write(value);
        received += value.byteLength;
        if (totalBytes && totalBytes > 0) {
          onProgress?.(Math.min(99, Math.round((received / totalBytes) * 99)));
        } else {
          onProgress?.(Math.min(95, 1 + Math.floor(received / (1024 * 1024))));
        }
      }
    }
    await commit();
    onProgress?.(100);
    return {
      ok: true,
      bytesWritten: received,
      totalBytes: totalBytes ?? received,
      fileHandle: handle,
    };
  } catch (e) {
    await commit();
    if (
      (e instanceof DOMException && e.name === 'AbortError') ||
      (e instanceof Error && e.name === 'AbortError') ||
      signal?.aborted
    ) {
      return {
        ok: false,
        canceled: true,
        bytesWritten: received,
        fileHandle: handle,
      };
    }
    return {
      ok: false,
      bytesWritten: received,
      fileHandle: handle,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export { toBlob };
