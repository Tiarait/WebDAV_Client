/**
 * `fetch` that goes through DavClient transport (Tauri native HTTP / web proxy).
 * zip.js HttpRangeReader and archive Range probes must use this on desktop —
 * browser `fetch` to a LAN DAV host is CORS-blocked ("Load failed" in WebKit).
 */

import type { DavClient } from '@webdav-client/core';

export type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/** Wrap DavClient.request as a Fetch-compatible function for zip.js / Range helpers. */
export function createDavFetch(client: DavClient): FetchLike {
  return async (input, init = {}) => {
    const url = requestUrl(input);
    const method = (init.method || 'GET').toUpperCase();
    const headers = new Headers(init.headers);
    return client.request(method, url, {
      ...init,
      method,
      headers,
    });
  };
}
