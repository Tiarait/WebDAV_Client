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

/** Parent directory of a DAV path (`/a/b/c` → `/a/b/`, `/file` → `/`). */
export function parentDirPath(path: string): string {
  const p = (path || '/').replace(/\/+$/, '') || '/';
  const i = p.lastIndexOf('/');
  return i <= 0 ? '/' : p.slice(0, i + 1);
}

/** Longest common parent directory for several paths (multi-select Location). */
export function commonParentPath(paths: string[]): string | null {
  if (!paths.length) return null;
  const parents = paths.map(parentDirPath);
  let prefix = parents[0]!;
  for (let i = 1; i < parents.length; i++) {
    const cur = parents[i]!;
    let n = 0;
    const max = Math.min(prefix.length, cur.length);
    while (n < max && prefix[n] === cur[n]) n += 1;
    prefix = prefix.slice(0, n);
    const slash = prefix.lastIndexOf('/');
    if (slash < 0) return '/';
    if (slash < prefix.length - 1) prefix = prefix.slice(0, slash + 1);
  }
  return prefix || '/';
}
