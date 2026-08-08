/**
 * WebDAV FS same-origin proxy for external servers (`/webdav-proxy/`).
 * Mirrors `client/src/js/platform/dev-proxy.js` (Ktor RouteWebdavRemoteProxy).
 */

import { normalizeBaseUrl } from '@webdav-client/core';
import { DAV_WEBDAVFS_PROXY_PREFIX } from '@webdav-client/platform-api';

export const WEBDAVFS_PROXY_AUTH_COOKIE = 'wd-webdav-auth';
export const WEBDAVFS_PROXY_BASE_COOKIE = 'wd-webdav-base';
export const WEBDAVFS_TARGET_BASE_HEADER = 'X-WebDAV-Target-Base';
/** Query fallback — `<video>`/`<img>` cannot send X-WebDAV-Target-Base. */
export const WEBDAVFS_TARGET_BASE_QUERY = 'wd_target_base';

function normalizeHost(host: string): string {
  const h = String(host || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h === '::1') return '127.0.0.1';
  return h;
}

/** Loopback hosts (localhost / 127.0.0.1 / ::1). */
export function isLoopbackUrl(url: string): boolean {
  try {
    return normalizeHost(new URL(url).hostname) === '127.0.0.1';
  } catch {
    return false;
  }
}

export function urlsEquivalent(a: string, b: string): boolean {
  if (!a || !b) return false;
  try {
    const na = normalizeBaseUrl(a);
    const nb = normalizeBaseUrl(b);
    if (na === nb) return true;
  } catch {
    /* fall through */
  }
  try {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'http://localhost';
    const ra = new URL(a, origin).href.replace(/\/+$/, '');
    const rb = new URL(b, origin).href.replace(/\/+$/, '');
    return ra === rb;
  } catch {
    return String(a).replace(/\/+$/, '') === String(b).replace(/\/+$/, '');
  }
}

/** Host advertises `/webdav-proxy/` via `/config-js`. */
export function isWebDavFsProxyEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  return window.devWebdavProxy === true;
}

/**
 * Whether requests to [base] should go through `/webdav-proxy/`.
 * - no host flag → never
 * - same-origin (builtin) → direct
 * - loopback only when the *page* is also loopback (dev browser → local DAV)
 * - otherwise (LAN WebView → 127.0.0.1, or any other host) → proxy
 */
export function shouldUseWebDavFsProxy(base: string): boolean {
  if (!isWebDavFsProxyEnabled() || !base) return false;
  let normalized: string;
  try {
    normalized = normalizeBaseUrl(base);
  } catch {
    return false;
  }
  try {
    if (typeof window !== 'undefined' && window.location?.origin) {
      if (new URL(normalized).origin === window.location.origin) return false;
      // Page on http://192.168.x.x:8080 → 127.0.0.1 is cross-origin (CORS).
      // Only skip proxy when browsing from loopback itself.
      if (isLoopbackUrl(normalized) && isLoopbackUrl(window.location.origin)) {
        return false;
      }
    } else if (isLoopbackUrl(normalized)) {
      return false;
    }
  } catch {
    return false;
  }
  return true;
}

/**
 * Rewrite an absolute upstream DAV URL to same-origin `/webdav-proxy/…`.
 * Returns the original URL when proxy is not needed.
 */
export function rewriteWebDavFsProxyUrl(
  url: string,
  targetBase: string,
): string {
  if (!shouldUseWebDavFsProxy(targetBase)) return url;
  let baseNorm: string;
  try {
    baseNorm = normalizeBaseUrl(targetBase);
  } catch {
    return url;
  }
  try {
    const abs = new URL(String(url), baseNorm);
    const base = new URL(baseNorm);
    if (abs.origin !== base.origin) return url;

    const basePath = base.pathname.replace(/\/+$/, '');
    let rel = abs.pathname;
    if (basePath && (rel === basePath || rel.startsWith(`${basePath}/`))) {
      rel = rel.slice(basePath.length) || '/';
    }
    if (!rel.startsWith('/')) rel = `/${rel}`;

    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : base.origin;
    return `${origin}${DAV_WEBDAVFS_PROXY_PREFIX}${rel}${abs.search}`;
  } catch {
    return url;
  }
}

export function syncWebDavFsProxyCookies(opts: {
  baseUrl?: string | null;
  username?: string | null;
  password?: string | null;
} = {}): void {
  if (!isWebDavFsProxyEnabled() || typeof document === 'undefined') return;
  try {
    const rawBase = opts.baseUrl;
    const base =
      rawBase && shouldUseWebDavFsProxy(rawBase)
        ? normalizeBaseUrl(rawBase)
        : null;
    if (base) {
      document.cookie = `${WEBDAVFS_PROXY_BASE_COOKIE}=${encodeURIComponent(base)}; path=/; SameSite=Lax`;
      const u = opts.username ?? '';
      const p = opts.password ?? '';
      // Only set auth when credentials are present — never clear on empty
      // password (stream URL refresh must keep an existing auth cookie).
      if (u && p) {
        document.cookie = `${WEBDAVFS_PROXY_AUTH_COOKIE}=${encodeURIComponent(btoa(`${u}:${p}`))}; path=/; SameSite=Lax`;
      }
    } else {
      clearWebDavFsProxyCookies();
    }
  } catch {
    /* ignore cookie failures */
  }
}

export function clearWebDavFsProxyCookies(): void {
  if (typeof document === 'undefined') return;
  try {
    document.cookie = `${WEBDAVFS_PROXY_BASE_COOKIE}=; path=/; Max-Age=0`;
    document.cookie = `${WEBDAVFS_PROXY_AUTH_COOKIE}=; path=/; Max-Age=0`;
  } catch {
    /* ignore */
  }
}

/**
 * Embed target base in the proxy URL so media elements (no custom headers)
 * still resolve upstream when cookies are missing or stale.
 */
export function withWebDavFsProxyMediaParams(
  proxyUrl: string,
  targetBase: string,
): string {
  if (!targetBase || !/\/webdav-proxy/i.test(proxyUrl)) return proxyUrl;
  try {
    const origin =
      typeof window !== 'undefined' && window.location?.href
        ? window.location.href
        : undefined;
    const u = new URL(proxyUrl, origin);
    if (!u.pathname.includes('/webdav-proxy')) return proxyUrl;
    let base: string;
    try {
      base = normalizeBaseUrl(targetBase);
    } catch {
      base = targetBase;
    }
    if (!u.searchParams.has(WEBDAVFS_TARGET_BASE_QUERY)) {
      u.searchParams.set(WEBDAVFS_TARGET_BASE_QUERY, base);
    }
    return u.href;
  } catch {
    return proxyUrl;
  }
}
