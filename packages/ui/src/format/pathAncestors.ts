import { joinPath } from '@webdav-client/core';
import { ensureDirSlash } from '../tree/types.js';

export interface PathAncestor {
  label: string;
  path: string;
}

/**
 * Ancestors from deepest to root for the toolbar path pill menu
 * (pred `path-toolbar.js`).
 */
export function pathAncestors(currentPath: string): PathAncestor[] {
  const parts = currentPath.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  const items: PathAncestor[] = [];
  for (let n = parts.length; n >= 1; n--) {
    const slice = parts.slice(0, n);
    let built = '/';
    for (const part of slice) {
      built = joinPath(built, decodeURIComponent(part));
    }
    items.push({
      label: '/' + slice.map((p) => decodeURIComponent(p)).join('/'),
      path: ensureDirSlash(built),
    });
  }
  items.push({ label: '/', path: '/' });
  return items;
}
