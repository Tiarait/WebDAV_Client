/** Normalize a WebDAV base or resource URL (trailing slash for collections). */
export function normalizeBaseUrl(raw: string): string {
  const href = new URL(raw.trim()).href;
  return href.endsWith('/') ? href : `${href}/`;
}

/**
 * Join base + relative path without dropping the base subpath.
 * `path` is DAV-relative (`/foo` or `foo`), not an origin-absolute server href.
 */
export function joinDavUrl(baseUrl: string, path = '/'): string {
  const base = normalizeBaseUrl(baseUrl);
  const cleaned = String(path || '/').replace(/^\/+/, '');
  if (!cleaned || cleaned === '/') return base;
  return new URL(cleaned, base).href;
}

/**
 * Resolve a PROPFIND href (absolute URL, absolute-path, or relative) against the DAV base.
 * Absolute-path hrefs like `/dav/file` must keep the leading `/` so they resolve from the origin.
 */
export function resolveHref(href: string, baseUrl: string): string {
  const base = normalizeBaseUrl(baseUrl);
  try {
    return new URL(String(href).trim(), base).href;
  } catch {
    return href;
  }
}

/** Pathname relative to DAV base (always starts with `/`). */
export function hrefToPath(href: string, baseUrl: string): string {
  const base = new URL(normalizeBaseUrl(baseUrl));
  const abs = new URL(resolveHref(href, baseUrl));
  let path = abs.pathname;
  const basePath = base.pathname.replace(/\/+$/, '') || '';
  if (basePath && (path === basePath || path.startsWith(`${basePath}/`))) {
    path = path.slice(basePath.length) || '/';
  }
  if (!path.startsWith('/')) path = `/${path}`;
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

export function pathBasename(path: string): string {
  const cleaned = path.replace(/\/+$/, '');
  const seg = cleaned.split('/').pop() || '';
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

/** Parent folder path (`/` for root children). */
export function pathParent(path: string): string | null {
  if (path === '/' || path === '') return null;
  const parts = path.replace(/\/+$/, '').split('/').filter(Boolean);
  parts.pop();
  return parts.length ? `/${parts.join('/')}/` : '/';
}

/** Join folder path + child name into a DAV-relative path. */
export function joinPath(dir: string, name: string): string {
  const base = dir.endsWith('/') ? dir : `${dir}/`;
  const clean = name.replace(/^\/+/, '');
  return `${base}${clean}`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || Number.isNaN(bytes)) return '—';
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  }
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function ensureCollectionUrl(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
}

/**
 * Some servers list a phantom child that duplicates the mount segment
 * (e.g. base `/webdav/` lists `/webdav/webdav/`). Ported from pred project.
 */
export function isPhantomMountUri(
  itemUri: string,
  parentFolderUri: string,
  baseUrl: string,
): boolean {
  try {
    const base = new URL(normalizeBaseUrl(baseUrl));
    const parent = new URL(ensureCollectionUrl(parentFolderUri), base);
    const basePath = base.pathname.replace(/\/+$/, '');
    const parentPath = parent.pathname.replace(/\/+$/, '');
    if (parentPath !== basePath) return false;

    const segs = basePath.split('/').filter(Boolean);
    const mount = segs[segs.length - 1];
    if (!mount) return false;

    const itemPath = new URL(itemUri, base).pathname.replace(/\/+$/, '');
    return itemPath === `${basePath}/${mount}`;
  } catch {
    return false;
  }
}
