/**
 * Origin Private File System bridge for cross-server copy when the browser
 * cannot stream a ReadableStream as a fetch request body (Safari, some WebViews).
 * GET → OPFS file → PUT(File) — File uploads are streamed by the engine without duplex.
 */

function randomName(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function canUseOpfsTransfer(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.storage &&
    typeof navigator.storage.getDirectory === 'function'
  );
}

export interface OpfsBufferOptions {
  signal?: AbortSignal;
  /** Known Content-Length (or listing size) for 0–100 progress. */
  knownSize?: number | null;
  onProgress?: (pct: number) => void;
}

/**
 * Download `response.body` into OPFS, then return a File for PUT.
 * Caller must call `cleanup` when done (success or failure).
 */
export async function bufferResponseToOpfsFile(
  response: Response,
  _fileName: string,
  signalOrOpts?: AbortSignal | OpfsBufferOptions,
): Promise<{ file: File; cleanup: () => Promise<void> }> {
  const opts: OpfsBufferOptions =
    signalOrOpts instanceof AbortSignal || signalOrOpts == null
      ? { signal: signalOrOpts ?? undefined }
      : signalOrOpts;
  const { signal, onProgress } = opts;
  const knownSize =
    opts.knownSize != null && opts.knownSize > 0
      ? opts.knownSize
      : Number(response.headers.get('content-length')) || 0;

  if (!canUseOpfsTransfer()) {
    throw new Error('OPFS is not available');
  }
  if (!response.body) {
    throw new Error('Response has no body');
  }
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  const root = await navigator.storage.getDirectory();
  const opfsName = randomName('wd-xfer');
  const handle = await root.getFileHandle(opfsName, { create: true });
  const writable = await handle.createWritable();

  const cleanup = async () => {
    try {
      await writable.abort();
    } catch {
      /* already closed */
    }
    try {
      await root.removeEntry(opfsName);
    } catch {
      /* ignore */
    }
  };

  try {
    const reader = response.body.getReader();
    let received = 0;
    for (;;) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        await cleanup();
        throw new DOMException('Aborted', 'AbortError');
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        await writable.write(value);
        received += value.byteLength;
        if (onProgress) {
          if (knownSize > 0) {
            onProgress(Math.min(99, Math.round((received / knownSize) * 100)));
          } else {
            onProgress(Math.min(95, Math.floor(received / (512 * 1024))));
          }
        }
      }
    }
    await writable.close();
    onProgress?.(100);
    const file = await handle.getFile();
    return {
      file,
      cleanup: async () => {
        try {
          await root.removeEntry(opfsName);
        } catch {
          /* ignore */
        }
      },
    };
  } catch (e) {
    await cleanup();
    throw e;
  }
}
