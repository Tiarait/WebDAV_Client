import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { convertFileSrc } from '@tauri-apps/api/core';
import type { DownloadToFileResult } from '@webdav-client/platform-api';

async function toBytes(data: Blob | ArrayBuffer | Uint8Array): Promise<Uint8Array> {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(await data.arrayBuffer());
}

/** Write under OS temp via Rust `open_bytes_as_file`, then open with the default app. */
export async function openLocalFile(
  fileName: string,
  data: Blob | ArrayBuffer | Uint8Array,
): Promise<void> {
  const contents = await toBytes(data);
  await invoke('open_bytes_as_file', {
    fileName,
    contents,
  });
}

/** Native Save dialog + write via Rust `save_bytes_as_file`. `false` = cancelled. */
export async function saveLocalFile(
  fileName: string,
  data: Blob | ArrayBuffer | Uint8Array,
): Promise<boolean> {
  const contents = await toBytes(data);
  return invoke<boolean>('save_bytes_as_file', {
    fileName,
    contents,
  });
}

interface NativeDownloadResult {
  ok: boolean;
  canceled?: boolean;
  path?: string | null;
  bytesWritten: number;
  totalBytes?: number | null;
  error?: string | null;
}

/**
 * Save dialog + stream GET → disk in Rust (no JS buffer / IPC body).
 * Pass `resumePath` + `resumeFrom` to append with HTTP Range (no dialog).
 * `signal` aborts via Rust `cancel_native_transfer` (discards the partial file).
 */
export async function downloadUrlToFile(options: {
  url: string;
  headers: Record<string, string>;
  fileName: string;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
  resumePath?: string;
  resumeFrom?: number;
  /** Skip Save dialog — write under OS temp (Open with default app). */
  toTemp?: boolean;
  /** After a successful write, open with the OS default handler. */
  openAfter?: boolean;
}): Promise<DownloadToFileResult> {
  const progressEvent = `download-progress-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const cancelId = progressEvent;
  const unlisten = await listen<number>(progressEvent, (event) => {
    const pct = typeof event.payload === 'number' ? event.payload : 0;
    options.onProgress?.(pct);
  });
  const onAbort = () => {
    void invoke('cancel_native_transfer', { id: cancelId });
  };
  if (options.signal?.aborted) {
    unlisten();
    return {
      ok: false,
      canceled: true,
      bytesWritten: options.resumeFrom ?? 0,
      totalBytes: null,
    };
  }
  options.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const raw = await invoke<NativeDownloadResult>('download_url_to_file', {
      url: options.url,
      headers: options.headers,
      fileName: options.fileName,
      progressEvent,
      resumePath: options.resumePath ?? null,
      resumeFrom: options.resumeFrom ?? 0,
      cancelId,
      toTemp: !!options.toTemp,
      openAfter: !!options.openAfter,
    });
    return {
      ok: !!raw.ok,
      canceled: !!raw.canceled || !!options.signal?.aborted,
      path: raw.path || undefined,
      bytesWritten: Number(raw.bytesWritten) || 0,
      totalBytes:
        raw.totalBytes == null || raw.totalBytes === undefined
          ? null
          : Number(raw.totalBytes),
      error: raw.error || undefined,
    };
  } finally {
    options.signal?.removeEventListener('abort', onAbort);
    unlisten();
  }
}

/** Temp file + `convertFileSrc` so webview can render PDF (and similar). */
export async function createPreviewUrl(
  fileName: string,
  data: Blob | ArrayBuffer | Uint8Array,
): Promise<{ url: string; revoke: () => void }> {
  const contents = await toBytes(data);
  const path = await invoke<string>('write_temp_file', {
    fileName,
    contents,
  });
  return {
    url: convertFileSrc(path),
    revoke: () => {
      /* temp files are left for OS cleanup; asset URLs need no revoke */
    },
  };
}

/** Temp files + native drag-out via Rust `drag` (Finder / Explorer). */
export async function dragOutFiles(
  files: { name: string; data: Blob | ArrayBuffer | Uint8Array }[],
): Promise<void> {
  if (!files.length) return;
  await invoke('drag_out_files', {
    files: await Promise.all(
      files.map(async (f) => ({
        name: f.name,
        contents: await toBytes(f.data),
      })),
    ),
  });
}
