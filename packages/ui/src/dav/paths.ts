/** Minimal shape `opPath`/transfer helpers need — satisfied by `DavResource` and `ClipboardEntry`. */
export interface DavPathLike {
  path: string;
  isDir: boolean;
}

/** WebDAV op path for an item — dirs need a trailing slash for MOVE/COPY/DELETE. */
export function opPath(item: DavPathLike): string {
  return item.isDir && !item.path.endsWith('/') ? `${item.path}/` : item.path;
}

/** Ensure a destination path carries a trailing slash when it names a directory. */
export function ensureDirPath(path: string, isDir: boolean): string {
  if (!isDir) return path;
  return path.endsWith('/') ? path : `${path}/`;
}
