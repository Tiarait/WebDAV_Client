import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';

/** Soft threshold — above this, chunked streaming PUT for browser `File` (no path). */
export const NATIVE_UPLOAD_THRESHOLD = 8 * 1024 * 1024;

/** Larger chunks = fewer IPC round-trips when we only have a `File` blob. */
const CHUNK_SIZE = 16 * 1024 * 1024;

function yieldToUi(): Promise<void> {
  return new Promise((r) => {
    window.setTimeout(r, 0);
  });
}

/** PUT directly from a filesystem path (OS drop / dialog) — native speed. */
export async function uploadFromPath(options: {
  path: string;
  url: string;
  headers: Record<string, string>;
  contentType?: string;
  signal?: AbortSignal;
  onProgress?: (pct: number) => void;
}): Promise<void> {
  if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const cancelId = `upload-path-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const progressEvent = options.onProgress ? cancelId : undefined;
  let unlisten: (() => void) | undefined;
  if (progressEvent && options.onProgress) {
    const { listen } = await import('@tauri-apps/api/event');
    unlisten = await listen<number>(progressEvent, (event) => {
      const pct = typeof event.payload === 'number' ? event.payload : 0;
      options.onProgress?.(pct);
    });
  }
  const onAbort = () => {
    void invoke('cancel_native_transfer', { id: cancelId });
  };
  options.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    await invoke('upload_path_put', {
      path: options.path,
      url: options.url,
      headers: options.headers,
      contentType: options.contentType || 'application/octet-stream',
      progressEvent: progressEvent ?? null,
      cancelId,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (options.signal?.aborted || /canceled/i.test(msg)) {
      throw new DOMException('Aborted', 'AbortError');
    }
    throw err;
  } finally {
    options.signal?.removeEventListener('abort', onAbort);
    unlisten?.();
  }
}

export async function expandUploadPaths(
  paths: string[],
): Promise<{ path: string; name: string; relativePath: string; size: number }[]> {
  if (!paths.length) return [];
  return invoke('expand_upload_paths', { paths });
}

/** Native rfd open dialog — files or folders. Empty array if cancelled. */
export async function pickUploadPaths(options: {
  directory?: boolean;
} = {}): Promise<string[]> {
  return invoke<string[]>('pick_upload_paths', {
    directory: !!options.directory,
  });
}

/**
 * Stream a browser `File` when no filesystem path is available (`<input type=file>`).
 * Prefer `uploadFromPath` for OS drag-drop.
 */
export async function uploadFile(options: {
  file: File;
  url: string;
  headers: Record<string, string>;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const { file, url, headers, onProgress, signal } = options;
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  const contentType = file.type || 'application/octet-stream';
  const id = await invoke<string>('start_put_stream', {
    url,
    headers,
    contentType,
    contentLength: file.size,
  });

  const onAbort = () => {
    void invoke('cancel_put_stream', { id });
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const total = file.size || 1;
    let offset = 0;
    let pending: Promise<ArrayBuffer> | null =
      offset < file.size
        ? file.slice(offset, Math.min(offset + CHUNK_SIZE, file.size)).arrayBuffer()
        : null;

    while (pending) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const end = Math.min(offset + CHUNK_SIZE, file.size);
      const nextOffset = end;
      const nextPending =
        nextOffset < file.size
          ? file
              .slice(nextOffset, Math.min(nextOffset + CHUNK_SIZE, file.size))
              .arrayBuffer()
          : null;
      const buf = await pending;
      pending = nextPending;
      await invoke('write_put_stream_chunk', {
        id,
        contents: new Uint8Array(buf),
      });
      offset = end;
      onProgress?.(Math.min(99, Math.round((offset / total) * 100)));
      if (offset % (CHUNK_SIZE * 2) === 0) await yieldToUi();
    }
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    await invoke('finish_put_stream', { id });
    onProgress?.(100);
  } catch (err) {
    try {
      await invoke('cancel_put_stream', { id });
    } catch {
      /* ignore */
    }
    throw err;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}

/** Native OS file drag-drop with filesystem paths (requires dragDropEnabled: true). */
export async function listenOsFileDrop(handlers: {
  onEnter?: () => void;
  onLeave?: () => void;
  onDrop: (paths: string[]) => void | Promise<void>;
}): Promise<() => void> {
  const webview = getCurrentWebview();
  return webview.onDragDropEvent((event) => {
    const payload = event.payload;
    if (payload.type === 'enter' || payload.type === 'over') {
      handlers.onEnter?.();
      return;
    }
    if (payload.type === 'leave') {
      handlers.onLeave?.();
      return;
    }
    if (payload.type === 'drop') {
      handlers.onLeave?.();
      void handlers.onDrop(payload.paths ?? []);
    }
  });
}
