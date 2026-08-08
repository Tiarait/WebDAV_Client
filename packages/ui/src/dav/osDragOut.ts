import { formatBytes, type DavClient, type DavResource } from '@webdav-client/core';
import { t } from '../i18n/index.js';

/** Soft cap — large files should use Download / Save instead. */
export const MAX_OS_DRAG_OUT_BYTES = 256 * 1024 * 1024;
/** Per-file cap inside the total budget. */
export const MAX_OS_DRAG_OUT_FILE_BYTES = 128 * 1024 * 1024;

export type OsDragOutFile = { name: string; data: Uint8Array };

export function osDragOutCandidates(entries: DavResource[]): DavResource[] {
  return entries.filter((e) => !e.isDir);
}

export function osDragOutBlockedReason(entries: DavResource[]): string | null {
  const files = osDragOutCandidates(entries);
  if (!files.length) {
    return t('Drag to Finder works with files — use Download for folders');
  }
  let total = 0;
  for (const f of files) {
    if (f.size != null && f.size > MAX_OS_DRAG_OUT_FILE_BYTES) {
      return t(
        'File is too large to drag out (%s) — use Download instead',
        formatBytes(f.size),
      );
    }
    if (f.size != null && f.size >= 0) total += f.size;
  }
  if (total > MAX_OS_DRAG_OUT_BYTES) {
    return t('Files are too large to drag out — use Download instead');
  }
  return null;
}

/** Download file bytes for native OS drag-out. */
export async function loadOsDragOutFiles(
  client: DavClient,
  entries: DavResource[],
  signal?: AbortSignal,
): Promise<OsDragOutFile[]> {
  const files = osDragOutCandidates(entries);
  const out: OsDragOutFile[] = [];
  let total = 0;
  for (const f of files) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (f.size != null && f.size > MAX_OS_DRAG_OUT_FILE_BYTES) {
      throw new Error(
        t(
          'File is too large to drag out (%s) — use Download instead',
          formatBytes(f.size),
        ),
      );
    }
    const res = await client.get(f.path, signal);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${f.name}`);
    }
    const cl = Number(res.headers.get('content-length')) || 0;
    if (cl > MAX_OS_DRAG_OUT_FILE_BYTES) {
      try {
        await res.body?.cancel();
      } catch {
        /* ignore */
      }
      throw new Error(
        t(
          'File is too large to drag out (%s) — use Download instead',
          formatBytes(cl),
        ),
      );
    }
    const data = new Uint8Array(await res.arrayBuffer());
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    total += data.byteLength;
    if (data.byteLength > MAX_OS_DRAG_OUT_FILE_BYTES || total > MAX_OS_DRAG_OUT_BYTES) {
      throw new Error(t('Files are too large to drag out — use Download instead'));
    }
    out.push({ name: f.name, data });
  }
  return out;
}
