/**
 * Server-side listing thumbnails — Dav token `x-thumb`, GET `?preview=1&x=360`.
 */
import type { DavClient, DavResource } from '@webdav-client/core';
import type { Platform } from '@webdav-client/platform-api';
import { resolveMediaSafeUrlNoBasic } from '../preview/streamUrl.js';
import { parseDavTokens } from './folderArchive.js';

export const SERVER_THUMB_DAV_TOKEN = 'x-thumb';
export const SERVER_THUMB_EDGE = 360;

export function davAdvertisesImageThumb(tokens: string[]): boolean {
  return tokens.includes(SERVER_THUMB_DAV_TOKEN);
}

/** OPTIONS fingerprint — true when Dav advertises x-thumb. */
export async function detectServerImageThumbs(client: DavClient): Promise<boolean> {
  try {
    const res = await client.options('/');
    const davHdr = res.headers.get('DAV') || res.headers.get('Dav');
    return davAdvertisesImageThumb(parseDavTokens(davHdr));
  } catch {
    return false;
  }
}

function withThumbQuery(url: string, edge: number): string {
  const u = new URL(
    url,
    typeof location !== 'undefined' ? location.href : undefined,
  );
  u.searchParams.set('preview', '1');
  u.searchParams.set('x', String(edge));
  return u.toString();
}

function prepareThumbRemotes(
  client: DavClient,
  item: DavResource,
  platform: Platform | null | undefined,
  edge: number,
): {
  prepared: { url: string; headers: Record<string, string> };
  adapted: { url: string; headers: Record<string, string> };
} {
  const preparedBase = client.prepareGet(item.path);
  const adaptedBase = platform?.adaptBrowserDavRequest
    ? platform.adaptBrowserDavRequest(preparedBase.url, preparedBase.headers)
    : preparedBase;
  return {
    prepared: {
      url: withThumbQuery(preparedBase.url, edge),
      headers: preparedBase.headers,
    },
    adapted: {
      url: withThumbQuery(adaptedBase.url, edge),
      headers: adaptedBase.headers,
    },
  };
}

export function prepareServerThumbGet(
  client: DavClient,
  item: DavResource,
  platform: Platform | null | undefined,
  edge = SERVER_THUMB_EDGE,
): { url: string; headers: Record<string, string> } {
  return prepareThumbRemotes(client, item, platform, edge).adapted;
}

/**
 * `<img src>` for a server thumb when the URL works without Authorization
 * (cookie `/webdav-proxy/`, same-origin, or public). Does **not** embed Basic
 * credentials in the URL — listing thumbs stay out of the DOM userinfo.
 * Returns null when an authenticated GET (blob) is required.
 */
export function resolveServerListingThumbUrl(
  client: DavClient,
  item: DavResource,
  platform: Platform | null | undefined,
  edge = SERVER_THUMB_EDGE,
): string | null {
  const { prepared, adapted } = prepareThumbRemotes(
    client,
    item,
    platform,
    edge,
  );
  // Prefer adapted (proxy) when media-safe; else prepared if it needs no auth header.
  const url = resolveMediaSafeUrlNoBasic(prepared, adapted);
  if (!url) return null;
  if (/\/webdav-proxy/i.test(url) || /\/webdav-proxy/i.test(adapted.url)) {
    platform?.syncProxyAuth?.({ baseUrl: client.baseUrl });
  }
  return url;
}

/**
 * Full-file `<img src>` when media-safe without Basic-in-URL (small listing originals).
 */
export function resolveDirectListingFileUrl(
  client: DavClient,
  item: DavResource,
  platform: Platform | null | undefined,
): string | null {
  const prepared = client.prepareGet(item.path);
  const adapted = platform?.adaptBrowserDavRequest
    ? platform.adaptBrowserDavRequest(prepared.url, prepared.headers)
    : prepared;
  const url = resolveMediaSafeUrlNoBasic(prepared, adapted);
  if (!url) return null;
  if (/\/webdav-proxy/i.test(url) || /\/webdav-proxy/i.test(adapted.url)) {
    platform?.syncProxyAuth?.({ baseUrl: client.baseUrl });
  }
  return url;
}

/**
 * Fetch a JPEG thumb from a server that advertises x-thumb.
 * Uses DavClient transport (not browser `fetch`) so desktop LAN hosts work
 * without CORS. Returns null on failure so the caller can fall back.
 */
export async function fetchServerListingThumb(
  client: DavClient,
  item: DavResource,
  platform: Platform | null | undefined,
  signal: AbortSignal,
  edge = SERVER_THUMB_EDGE,
): Promise<Blob | null> {
  const prepared = client.prepareGet(item.path);
  const u = new URL(prepared.url);
  u.searchParams.set('preview', '1');
  u.searchParams.set('x', String(edge));
  if (platform?.adaptBrowserDavRequest && /\/webdav-proxy/i.test(prepared.url)) {
    platform.syncProxyAuth?.({ baseUrl: client.baseUrl });
  }
  // Absolute URL + query; web transport rewrites to proxy when needed.
  const resp = await client.request('GET', u.toString(), {
    cache: 'no-store',
    signal,
  });
  if (!resp.ok) {
    try {
      await resp.body?.cancel();
    } catch {
      /* ignore */
    }
    return null;
  }
  const blob = await resp.blob();
  if (!blob.size) return null;
  // Server returns image/jpeg; accept any image/* as success.
  const type = (blob.type || resp.headers.get('content-type') || '').toLowerCase();
  if (type && !type.startsWith('image/') && !type.includes('octet-stream')) {
    return null;
  }
  return blob.type ? blob : new Blob([blob], { type: 'image/jpeg' });
}
