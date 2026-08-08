import type { DavTransport } from '@webdav-client/core';
import { normalizeBaseUrl } from '@webdav-client/core';
import {
  DAV_PROXY_PREFIX,
  DAV_WEBDAVFS_PROXY_PREFIX,
} from '@webdav-client/platform-api';
import {
  rewriteWebDavFsProxyUrl,
  shouldUseWebDavFsProxy,
  WEBDAVFS_TARGET_BASE_HEADER,
} from './webdavFsProxy.js';

export function createDirectTransport(): DavTransport {
  return (input, init) => fetch(input, init);
}

const CLIENT_BASE_HEADER = 'X-WebDAV-Client-Base';

function resolveRequestTargetBase(
  headers: Headers,
  getTargetBase: () => string,
): string {
  const clientBase = headers.get(CLIENT_BASE_HEADER);
  if (clientBase) headers.delete(CLIENT_BASE_HEADER);
  return normalizeBaseUrl(clientBase || getTargetBase());
}

function relativePathForProxy(abs: URL, targetBase: string): string {
  const base = new URL(targetBase);
  const basePath = base.pathname.replace(/\/+$/, '');
  let rel = abs.pathname;
  if (basePath && (rel === basePath || rel.startsWith(`${basePath}/`))) {
    rel = rel.slice(basePath.length) || '/';
  }
  if (!rel.startsWith('/')) rel = `/${rel}`;
  return rel;
}

/** Rewrite absolute DAV URLs through same-origin `/api/dav` (CLI / BFF). */
export function createProxyTransport(getTargetBase: () => string): DavTransport {
  return async (input, init = {}) => {
    const headers = new Headers(init.headers);
    const targetBase = resolveRequestTargetBase(headers, getTargetBase);
    const abs = new URL(String(input), targetBase);
    const rel = relativePathForProxy(abs, targetBase);

    headers.set('X-WebDAV-Target-Base', targetBase);
    return fetch(`${DAV_PROXY_PREFIX}${rel}${abs.search}`, { ...init, headers });
  };
}

/**
 * WebDAV FS APK/host transport: builtin / same-origin → direct;
 * other remotes (including loopback from a LAN WebView origin) → `/webdav-proxy/`.
 */
export function createWebDavFsProxyTransport(
  getTargetBase: () => string,
): DavTransport {
  return async (input, init = {}) => {
    const headers = new Headers(init.headers);
    const targetBase = resolveRequestTargetBase(headers, getTargetBase);

    if (!shouldUseWebDavFsProxy(targetBase)) {
      return fetch(input, { ...init, headers });
    }

    const abs = new URL(String(input), targetBase);
    const rel = relativePathForProxy(abs, targetBase);
    headers.set(WEBDAVFS_TARGET_BASE_HEADER, targetBase);

    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : new URL(targetBase).origin;
    return fetch(`${origin}${DAV_WEBDAVFS_PROXY_PREFIX}${rel}${abs.search}`, {
      ...init,
      headers,
    });
  };
}

/** Resolve a path URL, rewriting through `/webdav-proxy` when needed. */
export function resolveWebDavFsUrl(targetBase: string, absoluteOrPath: string): string {
  return rewriteWebDavFsProxyUrl(absoluteOrPath, targetBase);
}
