import { hostLabel, type ServerRecord } from './useServersRegistry.js';
import { isTagColor, type TagColor } from './useItemTags.js';
import type { SettingsCategory } from '../browser/settingsCategories.js';

export interface LocationHashTarget {
  /** Matched server host (e.g. `192.168.31.114:8080`), or null = active/last server. */
  host: string | null;
  /** Absolute DAV path, always starts with `/`. */
  path: string;
  /** Browse-by-tag mode (`#/tags/red`). */
  tag?: TagColor;
  /** Settings overlay (`#/settings` or `#/settings/appearance`). */
  settings?: SettingsCategory;
}

const SETTINGS_IDS: SettingsCategory[] = ['appearance', 'behavior', 'limits', 'system'];

function isSettingsCategory(id: string): id is SettingsCategory {
  return (SETTINGS_IDS as string[]).includes(id);
}

/** Normalize a DAV path to `/…` form. */
export function normalizeDavPath(path: string): string {
  let p = path.trim() || '/';
  if (!p.startsWith('/')) p = `/${p}`;
  p = p.replace(/\/{2,}/g, '/');
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  try {
    return p
      .split('/')
      .map((seg, i) => (i === 0 ? '' : decodeURIComponent(seg)))
      .join('/') || '/';
  } catch {
    return p || '/';
  }
}

/** Browser page host (`hostname:port`), or null outside http(s). */
export function pageLocationHost(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const proto = window.location.protocol;
    if (proto !== 'http:' && proto !== 'https:') return null;
    return window.location.host || null;
  } catch {
    return null;
  }
}

function hostsEqual(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * True when `host` is this page's origin — hash can omit it
 * (`/#/Download` instead of `/#/192.168.1.1:8080/Download`).
 */
export function isPageOriginHost(host: string): boolean {
  const page = pageLocationHost();
  return !!page && hostsEqual(host, page);
}

/**
 * Parse `location.hash` deep links:
 * - `` (no hash) or `#/` → root on active server
 * - `#/settings` / `#/settings/appearance` → settings overlay
 * - `#/tags/red` → browse by tag
 * - `#/test/1` → path on active (same-origin) server
 * - `#/192.168.31.114:8080/test/1` → that server + path (other host, or legacy same-origin)
 */
export function parseLocationHash(
  hash: string,
  servers: ServerRecord[],
  opts?: { davMount?: string | null },
): LocationHashTarget | null {
  let raw = (hash || '').replace(/^#/, '').trim();
  // No hash (bare `http://host/`) = server root, not “restore last folder”.
  // Last folder still applies when switching servers without an explicit path.
  if (!raw) return { host: null, path: '/' };
  if (!raw.startsWith('/')) raw = `/${raw}`;
  if (raw === '/') return { host: null, path: '/' };

  const body = raw.slice(1);

  // `#/settings` or `#/settings/<category>`
  if (body === 'settings' || body.startsWith('settings/')) {
    const catRaw =
      body === 'settings' ? '' : body.slice('settings/'.length).split('/')[0] || '';
    return {
      host: null,
      path: '/',
      settings: isSettingsCategory(catRaw) ? catRaw : 'appearance',
    };
  }

  // `#/tags/<color>` — Finder-style tag browse (must win over host parsing).
  if (body === 'tags' || body.startsWith('tags/')) {
    const colorId = body === 'tags' ? '' : body.slice('tags/'.length).split('/')[0] || '';
    if (isTagColor(colorId)) {
      return { host: null, path: '/', tag: colorId };
    }
    return null;
  }

  const hosts = servers
    .map((s) => hostLabel(s.url))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  for (const h of hosts) {
    if (body === h || body.startsWith(`${h}/`)) {
      const rest = body.slice(h.length);
      // Same-origin: treat as path-only so active/builtin session is used.
      return {
        host: isPageOriginHost(h) ? null : h,
        path: stripMountEchoFromDavPath(normalizeDavPath(rest || '/'), opts?.davMount),
      };
    }
  }

  // Bare `#/host:port/...` even if server not saved yet — still expose host for later connect.
  const m = body.match(/^([^/]+:\d+)(\/.*)?$/);
  if (m?.[1]) {
    const h = m[1];
    return {
      host: isPageOriginHost(h) ? null : h,
      path: stripMountEchoFromDavPath(normalizeDavPath(m[2] || '/'), opts?.davMount),
    };
  }

  return {
    host: null,
    path: stripMountEchoFromDavPath(normalizeDavPath(raw), opts?.davMount),
  };
}

/**
 * Build shareable hash.
 * Same page origin → `#/path` (no host echo). Other DAV host → `#/host/path`.
 */
export function formatLocationHash(host: string, path: string): string {
  const p = normalizeDavPath(path);
  const encoded = p
    .split('/')
    .map((seg, i) => (i === 0 ? '' : encodeURIComponent(seg)))
    .join('/');
  const pathPart = encoded === '/' ? '/' : encoded;
  if (isPageOriginHost(host)) {
    return `#${pathPart === '/' ? '/' : pathPart}`;
  }
  return `#/${host}${pathPart === '/' ? '/' : pathPart}`;
}

/**
 * Pathname of the DAV mount with a trailing slash (`/` or `/webdav/`).
 * Used so shareable URLs stay under the mount (`/webdav/#/Download`).
 */
export function davMountPathname(
  davBaseUrl?: string | null,
  origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost',
): string {
  const raw = davBaseUrl?.trim();
  if (!raw) return '/';
  try {
    const abs = raw.startsWith('/') ? new URL(raw, origin) : new URL(raw);
    let p = abs.pathname || '/';
    if (!p.startsWith('/')) p = `/${p}`;
    p = p.replace(/\/{2,}/g, '/');
    if (!p.endsWith('/')) p += '/';
    return p === '//' ? '/' : p;
  } catch {
    return '/';
  }
}

function pathnameKey(pathname: string): string {
  const p = (pathname || '/').replace(/\/{2,}/g, '/');
  if (p === '/' || p === '') return '/';
  return p.replace(/\/+$/, '') || '/';
}

/**
 * Map the browser pathname onto a DAV path relative to [mount].
 * - mount `/`, path `/Download` → `/Download`
 * - mount `/webdav/`, path `/webdav` or `/webdav/` → `/`
 * - mount `/webdav/`, path `/webdav/Download` → `/Download`
 * - mount `/webdav/`, path `/other` → `null` (outside mount — do not promote)
 */
export function davPathFromPagePathname(
  pathname: string,
  mountPathname: string,
): string | null {
  const path = pathname || '/';
  const mount = davMountPathname(mountPathname);
  const pathKey = pathnameKey(path).toLowerCase();
  const mountKey = pathnameKey(mount).toLowerCase();

  if (mountKey === '/') {
    return normalizeDavPath(path);
  }
  if (pathKey === mountKey) return '/';

  const pathNorm = (path.startsWith('/') ? path : `/${path}`).replace(/\/{2,}/g, '/');
  if (pathNorm.toLowerCase().startsWith(mount.toLowerCase())) {
    return normalizeDavPath(`/${pathNorm.slice(mount.length)}`);
  }
  const mountPrefix = `${mountKey}/`;
  if (pathNorm.toLowerCase().startsWith(mountPrefix)) {
    return normalizeDavPath(pathNorm.slice(mountKey.length));
  }
  return null;
}

/**
 * Drop a duplicated mount segment from a hash DAV path
 * (`#/webdav` or `#/webdav/Download` when mount is `/webdav/` → `/` / `/Download`).
 */
export function stripMountEchoFromDavPath(
  davPath: string,
  mountPathname?: string | null,
): string {
  const mount = davMountPathname(mountPathname);
  const mountKey = pathnameKey(mount);
  if (mountKey === '/') return normalizeDavPath(davPath);

  const mountBody = mountKey.replace(/^\//, '');
  if (!mountBody) return normalizeDavPath(davPath);

  const p = normalizeDavPath(davPath);
  if (p.toLowerCase() === `/${mountBody}`.toLowerCase()) return '/';
  if (p.toLowerCase().startsWith(`/${mountBody.toLowerCase()}/`)) {
    return normalizeDavPath(p.slice(mountBody.length + 1));
  }
  return p;
}

/**
 * Absolute URL path + hash for `history.pushState` / `replaceState`.
 * Keeps the DAV mount prefix: `/#/Download` or `/webdav/#/Download`.
 */
export function locationHashHref(
  hashWithPound: string,
  mountPathname = '/',
): string {
  const hash = hashWithPound.startsWith('#')
    ? hashWithPound
    : `#${hashWithPound}`;
  const mount = davMountPathname(mountPathname);
  return `${mount}${hash}`;
}

const RESERVED_PATH_PREFIXES = [
  '/~assets~/',
  '/webdav-proxy',
  '/config-js',
  '/logout',
  '/logs',
  '/check_space',
  '/favicon.ico',
  '/.well-known/',
];

function isReservedPathname(pathname: string, uiBase?: string | null): boolean {
  const p = pathname || '/';
  const lower = p.toLowerCase();
  if (
    RESERVED_PATH_PREFIXES.some(
      (prefix) =>
        lower === prefix.replace(/\/$/, '') || lower.startsWith(prefix),
    )
  ) {
    return true;
  }
  const base = uiBase?.trim();
  if (base && base !== '/') {
    const b = base.endsWith('/') ? base : `${base}/`;
    const bKey = pathnameKey(b).toLowerCase();
    if (pathnameKey(p).toLowerCase() === bKey) return true;
    if (lower.startsWith(b.toLowerCase()) || lower.startsWith(`${bKey}/`)) {
      return true;
    }
  }
  return false;
}

function isSpecialHashBody(rawHash: string): boolean {
  const body = rawHash.replace(/^#/, '').replace(/^\//, '');
  return (
    body === 'settings' ||
    body.startsWith('settings/') ||
    body === 'tags' ||
    body.startsWith('tags/')
  );
}

function normalizeHash(hash: string): string {
  const h = (hash || '').replace(/^#/, '').trim();
  if (!h || h === '/') return '#/';
  const path = h.startsWith('/') ? h : `/${h}`;
  return path === '/' ? '#/' : `#${normalizeDavPath(path)}`;
}

export interface PromotePathnameOptions {
  /** Builtin / embed DAV root (`/`, `/webdav/`, absolute URL). */
  davBaseUrl?: string | null;
  /** SPA asset prefix (e.g. `/~assets~/`) — never promote as a DAV path. */
  uiBase?: string | null;
}

/**
 * When the host SPA-fallback serves index.html for a DAV path
 * (`http://host/webdav/Download/1`), rewrite to a hash deep link under the
 * mount (`http://host/webdav/#/Download/1`) so boot opens that folder.
 *
 * Rules:
 * - Mount root (`/webdav` / `/webdav/`) → `#/` (never `#/webdav`)
 * - Path outside a non-root mount → do not promote
 * - Single-segment pathname with no configured mount → do not promote
 *   (ambiguous: often the mount itself)
 *
 * @returns true if `location` was changed.
 */
export function promotePathnameToHash(
  opts: PromotePathnameOptions = {},
): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const proto = window.location.protocol;
    if (proto !== 'http:' && proto !== 'https:') return false;

    const mount = davMountPathname(opts.davBaseUrl);
    const mountConfigured = !!opts.davBaseUrl?.trim();
    const pathname = window.location.pathname || '/';
    const host = window.location.host;
    if (!host) return false;

    const rawIn = (window.location.hash || '').replace(/^#/, '').trim();
    let hashFromUrl = '#/';
    if (rawIn && isSpecialHashBody(rawIn)) {
      hashFromUrl = rawIn.startsWith('/') ? `#${rawIn}` : `#/${rawIn}`;
    } else if (rawIn) {
      const stripped = stripMountEchoFromDavPath(
        rawIn.startsWith('/') ? rawIn : `/${rawIn}`,
        mount,
      );
      hashFromUrl = stripped === '/' ? '#/' : `#${stripped}`;
    }

    const onUiAssets = isReservedPathname(pathname, opts.uiBase);
    const pathKey = pathnameKey(pathname);
    const mountKey = pathnameKey(mount);

    // Pathname → DAV path relative to mount (null = outside / skip promote).
    let fromPath: string | null = null;
    if (onUiAssets) {
      fromPath = null;
    } else if (pathKey === '/') {
      fromPath = mountKey === '/' ? '/' : null;
    } else {
      fromPath = davPathFromPagePathname(pathname, mount);
    }

    const hashIsRoot = hashFromUrl === '#/' || hashFromUrl === '#';
    let davPath: string | null = null;

    if (!hashIsRoot && isSpecialHashBody(hashFromUrl)) {
      // Settings / tags — pin under mount (or keep assets path).
      const desiredHref = onUiAssets
        ? `${pathname}${hashFromUrl}`
        : locationHashHref(hashFromUrl, mount);
      return replaceIfChanged(desiredHref);
    }

    if (!hashIsRoot) {
      // Explicit hash wins (already mount-stripped).
      davPath = normalizeDavPath(hashFromUrl.slice(1));
    } else if (fromPath != null) {
      davPath = fromPath;
    } else if (!mountConfigured) {
      const segs = pathKey.split('/').filter(Boolean);
      // Ambiguous single segment without known mount — do not promote.
      if (segs.length <= 1 || onUiAssets) return false;
      davPath = normalizeDavPath(pathname);
    } else if (pathKey === mountKey) {
      // On mount with empty/root hash (after strip) → normalize to mount#/.
      davPath = '/';
    } else {
      return false;
    }

    const hashFinal =
      davPath === '/' ? '#/' : formatLocationHash(host, davPath);

    const desiredHref = onUiAssets
      ? `${pathname}${hashFinal}`
      : locationHashHref(hashFinal, mount);

    return replaceIfChanged(desiredHref);
  } catch {
    return false;
  }
}

function replaceIfChanged(desiredHref: string): boolean {
  const here = new URL(window.location.href);
  const nextUrl = new URL(desiredHref, window.location.origin);
  if (
    pathnameKey(here.pathname) === pathnameKey(nextUrl.pathname) &&
    normalizeHash(here.hash) === normalizeHash(nextUrl.hash)
  ) {
    return false;
  }
  history.replaceState(null, '', desiredHref);
  return true;
}

/** Tag-browse hash: `#/tags/red`. */
export function formatTagLocationHash(color: TagColor): string {
  return `#/tags/${color}`;
}

/** Settings hash: `#/settings/appearance`. */
export function formatSettingsLocationHash(
  category: SettingsCategory = 'appearance',
): string {
  return `#/settings/${category}`;
}

/** Last path segment for topbar title, or null at server root. */
export function folderNameFromPath(path: string): string | null {
  const parts = normalizeDavPath(path).split('/').filter(Boolean);
  if (!parts.length) return null;
  return parts[parts.length - 1] ?? null;
}

export function findServerByHost(
  servers: ServerRecord[],
  host: string,
): ServerRecord | null {
  const want = host.toLowerCase();
  return (
    servers.find((s) => hostLabel(s.url).toLowerCase() === want) ??
    servers.find((s) => s.label.toLowerCase() === want) ??
    null
  );
}
