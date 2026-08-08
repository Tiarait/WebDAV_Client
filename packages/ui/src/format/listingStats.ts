import type { DavResource } from '@webdav-client/core';
import { formatBytes } from '../format.js';
import { t } from '../i18n/index.js';

/** Pred listing-render: `N items • N folders • N files • size • Free: …` */
export function formatListingStats(
  items: DavResource[],
  quotaAvailable?: number | null,
  /** When set (quota root), prefer over summed child sizes — those omit nested trees. */
  quotaUsed?: number | null,
): string {
  const files = items.filter((i) => !i.isDir);
  const dirs = items.filter((i) => i.isDir);
  const totalSize = files.reduce((sum, i) => sum + (typeof i.size === 'number' ? i.size : 0), 0);
  const parts = [
    t('%d items', items.length),
    t('%d folders', dirs.length),
    t('%d files', files.length),
  ];
  if (quotaUsed != null) parts.push(formatBytes(quotaUsed));
  else if (totalSize) parts.push(formatBytes(totalSize));
  if (quotaAvailable != null) {
    parts.push(`${t('Free')}: ${formatBytes(quotaAvailable)}`);
  }
  return parts.join(' • ');
}

/** Pred selection-toolbar: files/folders mix for the selected set. */
export function formatSelectionStats(selected: DavResource[]): string {
  const files = selected.filter((i) => !i.isDir).length;
  const dirs = selected.filter((i) => i.isDir).length;
  if (files && dirs) return t('%d files, %d folders', files, dirs);
  if (files) return t('%d files', files);
  if (dirs) return t('%d folders', dirs);
  return '';
}
