import type { DavTransport } from '@webdav-client/core';
import { normalizeBaseUrl } from '@webdav-client/core';
import { DAV_PROXY_PREFIX } from '@webdav-client/platform-api';

export function createDirectTransport(): DavTransport {
  return (input, init) => fetch(input, init);
}

const CLIENT_BASE_HEADER = 'X-WebDAV-Client-Base';

/** Rewrite absolute DAV URLs through same-origin `/api/dav`. */
export function createProxyTransport(getTargetBase: () => string): DavTransport {
  return async (input, init = {}) => {
    const headers = new Headers(init.headers);
    const clientBase = headers.get(CLIENT_BASE_HEADER);
    if (clientBase) headers.delete(CLIENT_BASE_HEADER);

    // Prefer the DavClient that issued the request (multi-server tag browse,
    // background stats, …). Fall back to the session target from connect.
    const targetBase = normalizeBaseUrl(clientBase || getTargetBase());
    const abs = new URL(String(input), targetBase);
    const base = new URL(targetBase);
    const basePath = base.pathname.replace(/\/+$/, '');
    let rel = abs.pathname;
    if (basePath && (rel === basePath || rel.startsWith(`${basePath}/`))) {
      rel = rel.slice(basePath.length) || '/';
    }
    if (!rel.startsWith('/')) rel = `/${rel}`;

    headers.set('X-WebDAV-Target-Base', targetBase);
    return fetch(`${DAV_PROXY_PREFIX}${rel}${abs.search}`, { ...init, headers });
  };
}
