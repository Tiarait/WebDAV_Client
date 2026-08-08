import { formatBytes } from '@webdav-client/core';
import { folderIconId } from './format/folderIcons.js';
import {
  formatAbsoluteDateTime,
  formatAbsoluteTime,
  usesRelativeDates,
} from './format/dateTimePrefs.js';
import { t, getLocale } from './i18n/index.js';

export { formatBytes, folderIconId };
export { fileTypeIconId, fileTypeKind, fileExtLower } from './format/fileTypeIcon.js';
export {
  type DateFormatPref,
  type TimeFormatPref,
  type DateTimeFormatPrefs,
  dateTimeFormatRev,
  previewDateTimeFormat,
  isDateFormatPref,
  isTimeFormatPref,
  normalizeDateTimeFormatPrefs,
  applyDateTimeFormatPrefs,
} from './format/dateTimePrefs.js';

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Listing cards: relative (“2 hours ago”) when enabled, else absolute.
 * Sheets / health always use {@link formatDateTime}.
 */
export function formatRelativeDate(date: Date | null): string {
  if (!date || Number.isNaN(+date)) return '';
  if (!usesRelativeDates()) return formatDateTime(date);

  const loc = getLocale();
  const now = new Date();
  const hours = (+now - +date) / 3600 / 1000;
  if (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  ) {
    if (hours <= 1) return t('%d minutes ago', Math.max(1, Math.round(hours * 60)));
    return t('%d hours ago', Math.round(hours));
  }
  if (hours <= 24) {
    return t('Yesterday, %s', formatAbsoluteTime(date, loc));
  }
  return formatDateTime(date);
}

export function formatDateTime(date: Date | null): string {
  if (!date || Number.isNaN(+date)) return '';
  return formatAbsoluteDateTime(date, getLocale());
}

export function fileExtLabel(name: string): string {
  const i = name.lastIndexOf('.');
  if (i <= 0 || i === name.length - 1) return ' ';
  return name.slice(i + 1).toUpperCase();
}

/** Pred meta: `size • relative date` */
export function itemMetaLine(item: {
  isDir: boolean;
  size: number | null;
  childCount: number | null;
  modified: Date | null;
}): string {
  const sizePart = item.isDir
    ? item.size != null && item.size > 0
      ? formatBytes(item.size)
      : item.childCount != null
        ? String(item.childCount)
        : ''
    : item.size != null
      ? formatBytes(item.size)
      : '';
  const when = formatRelativeDate(item.modified);
  return [sizePart, when].filter(Boolean).join(' • ');
}
