import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { convertFileSrc } from '@tauri-apps/api/core';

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

/**
 * Save dialog + stream GET → disk in Rust (no JS buffer / IPC body).
 * Use for large DAV downloads on desktop.
 */
export async function downloadUrlToFile(options: {
  url: string;
  headers: Record<string, string>;
  fileName: string;
  onProgress?: (pct: number) => void;
}): Promise<boolean> {
  const progressEvent = `download-progress-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const unlisten = await listen<number>(progressEvent, (event) => {
    const pct = typeof event.payload === 'number' ? event.payload : 0;
    options.onProgress?.(pct);
  });
  try {
    return await invoke<boolean>('download_url_to_file', {
      url: options.url,
      headers: options.headers,
      fileName: options.fileName,
      progressEvent,
    });
  } finally {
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
