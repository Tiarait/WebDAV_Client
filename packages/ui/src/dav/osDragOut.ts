import type { DavClient, DavResource } from '@webdav-client/core';
import { t } from '../i18n/index.js';

/** Soft cap — large files should use Download / Save instead. */
export const MAX_OS_DRAG_OUT_BYTES = 80 * 1024 * 1024;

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
    const res = await client.get(f.path, signal);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${f.name}`);
    }
    const data = new Uint8Array(await res.arrayBuffer());
    total += data.byteLength;
    if (total > MAX_OS_DRAG_OUT_BYTES) {
      throw new Error(t('Files are too large to drag out — use Download instead'));
    }
    out.push({ name: f.name, data });
  }
  return out;
}
