import type { DavResource } from '@webdav-client/core';
import { formatBytes } from '../format.js';
import { t } from '../i18n/index.js';
import type { AskConfirm } from '../composables/useDialogs.js';

export interface DownloadSummary {
  /** Files and (optionally) folders to download. */
  items: DavResource[];
  fileCount: number;
  folderCount: number;
  totalBytes: number;
  sizeLabel: string | null;
}

/**
 * Build downloadable list: always files; folders only when `includeFolders`.
 * Folder sizes from PROPFIND are usually absent — size label is files only.
 */
export function summarizeDownload(
  items: DavResource[],
  opts?: { includeFolders?: boolean },
): DownloadSummary {
  const includeFolders = !!opts?.includeFolders;
  const out: DavResource[] = [];
  let fileCount = 0;
  let folderCount = 0;
  let totalBytes = 0;
  let anyKnown = false;
  for (const item of items) {
    if (item.isDir) {
      if (!includeFolders) continue;
      out.push(item);
      folderCount += 1;
      continue;
    }
    out.push(item);
    fileCount += 1;
    if (typeof item.size === 'number' && Number.isFinite(item.size) && item.size >= 0) {
      totalBytes += item.size;
      anyKnown = true;
    }
  }
  return {
    items: out,
    fileCount,
    folderCount,
    totalBytes,
    sizeLabel: anyKnown ? formatBytes(totalBytes) : null,
  };
}

/**
 * Confirm before multi-item download. Single file skips the dialog unless `force`.
 * Single folder (ZIP) also skips unless `force`.
 * Returns the list to download, or `null` if canceled / empty.
 */
export async function confirmBulkDownload(
  items: DavResource[],
  confirm: AskConfirm,
  opts?: { title?: string; force?: boolean; includeFolders?: boolean },
): Promise<DavResource[] | null> {
  const { items: list, fileCount, folderCount, sizeLabel } = summarizeDownload(
    items,
    { includeFolders: opts?.includeFolders },
  );
  const count = list.length;
  if (!count) return null;
  if (count === 1 && !opts?.force) return list;

  let message: string;
  if (count === 1) {
    const name = list[0]!.name;
    const asZip = list[0]!.isDir;
    if (asZip) {
      message = t('Download “%s” as ZIP?', name);
    } else {
      message = sizeLabel
        ? t('Download “%s” (%s)?', name, sizeLabel)
        : t('Download “%s”?', name);
    }
  } else if (folderCount && fileCount) {
    message = sizeLabel
      ? t('Download %d items (%s)? Folders download as ZIP.', count, sizeLabel)
      : t('Download %d items? Folders download as ZIP.', count);
  } else if (folderCount) {
    message = t('Download %d folders as ZIP?', folderCount);
  } else {
    message = sizeLabel
      ? t('Download %d files (%s)?', count, sizeLabel)
      : t('Download %d files?', count);
  }

  const ok = await confirm(message, {
    title: opts?.title ?? t('Download'),
    okLabel: t('Download'),
    icon: 'download',
  });
  return ok ? list : null;
}
