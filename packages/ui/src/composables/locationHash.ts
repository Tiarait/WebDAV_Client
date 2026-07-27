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

const SETTINGS_IDS: SettingsCategory[] = ['appearance', 'behavior', 'system'];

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

/**
 * Parse `location.hash` deep links:
 * - `` (no hash) or `#/` → root on active server
 * - `#/settings` / `#/settings/appearance` → settings overlay
 * - `#/tags/red` → browse by tag
 * - `#/test/1` → path on active server
 * - `#/192.168.31.114:8080/test/1` → that server + path
 */
export function parseLocationHash(
  hash: string,
  servers: ServerRecord[],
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
      return {
        host: h,
        path: normalizeDavPath(rest || '/'),
      };
    }
  }

  // Bare `#/host:port/...` even if server not saved yet — still expose host for later connect.
  const m = body.match(/^([^/]+:\d+)(\/.*)?$/);
  if (m?.[1]) {
    return {
      host: m[1],
      path: normalizeDavPath(m[2] || '/'),
    };
  }

  return { host: null, path: normalizeDavPath(raw) };
}

/** Build shareable hash: `#/host/path`. */
export function formatLocationHash(host: string, path: string): string {
  const p = normalizeDavPath(path);
  const encoded = p
    .split('/')
    .map((seg, i) => (i === 0 ? '' : encodeURIComponent(seg)))
    .join('/');
  return `#/${host}${encoded === '/' ? '/' : encoded}`;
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
