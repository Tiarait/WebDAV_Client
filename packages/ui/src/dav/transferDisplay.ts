import { formatBytes, type DavResource } from '@webdav-client/core';
import { folderIconId } from '../format/folderIcons.js';

/** Last path segment, e.g. `/a/b/c/` -> `c`. */
export function labelFromPath(path: string): string {
  const parts = path.replace(/\/+$/, '').split('/').filter(Boolean);
  return parts[parts.length - 1] || '/';
}

/** Breadcrumb-style path display, e.g. `/a/b/c/` -> `a / b / c`. */
export function displayFromPath(path: string): string {
  const parts = path.replace(/\/+$/, '').split('/').filter(Boolean);
  return parts.length ? parts.join(' / ') : '/';
}

export function entryIcon(entry: DavResource): string {
  return entry.isDir ? folderIconId({ childCount: entry.childCount }) : 'open-file';
}

export function entryMeta(entry: DavResource): string {
  if (!entry.isDir) return entry.size != null ? formatBytes(entry.size) : '';
  if (entry.size != null) return formatBytes(entry.size);
  if (entry.childCount != null) return String(entry.childCount);
  return '';
}
