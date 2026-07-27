import type { DavResource } from '@webdav-client/core';
import { formatBytes } from '../format.js';
import { t } from '../i18n/index.js';
import type { AskConfirm } from '../composables/useDialogs.js';

/** Files only + total size from PROPFIND (null size treated as unknown). */
export function summarizeDownload(items: DavResource[]): {
  files: DavResource[];
  count: number;
  totalBytes: number;
  sizeLabel: string | null;
} {
  const files = items.filter((i) => !i.isDir);
  let totalBytes = 0;
  let anyKnown = false;
  for (const f of files) {
    if (typeof f.size === 'number' && Number.isFinite(f.size) && f.size >= 0) {
      totalBytes += f.size;
      anyKnown = true;
    }
  }
  return {
    files,
    count: files.length,
    totalBytes,
    sizeLabel: anyKnown ? formatBytes(totalBytes) : null,
  };
}

/**
 * Confirm before multi-file download. Single file skips the dialog unless `force`.
 * Returns the file list to download, or `null` if canceled / empty.
 */
export async function confirmBulkDownload(
  items: DavResource[],
  confirm: AskConfirm,
  opts?: { title?: string; force?: boolean },
): Promise<DavResource[] | null> {
  const { files, count, sizeLabel } = summarizeDownload(items);
  if (!count) return null;
  if (count === 1 && !opts?.force) return files;

  let message: string;
  if (count === 1) {
    const name = files[0]!.name;
    message = sizeLabel
      ? t('Download “%s” (%s)?', name, sizeLabel)
      : t('Download “%s”?', name);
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
  return ok ? files : null;
}
