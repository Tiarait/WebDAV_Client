import { parsePropfindXml } from './listing.js';
import { mergeListingDelta } from './listingSync.js';
import {
  ensureCollectionUrl,
  joinDavUrl,
  normalizeBaseUrl,
} from './paths.js';
import { PROPFIND_LISTING_XML, PROPFIND_META_XML, syncCollectionXml } from './props.js';
import { parseSyncCollectionXml } from './syncCollection.js';
import type {
  DavClientOptions,
  DavListing,
  DavMoveCopyOptions,
  DavPutOptions,
  DavResource,
  DavTransport,
  SyncCollectionResult,
} from './types.js';

export class DavError extends Error {
  readonly status: number;
  readonly statusText: string;
  readonly body: string;

  constructor(status: number, statusText: string, body = '') {
    super(formatDavHttpError(status, statusText, body));
    this.name = 'DavError';
    this.status = status;
    this.statusText = statusText;
    this.body = body;
  }
}

/** English diagnostic for HTTP status (+ optional proxy/body detail). Kept untranslated. */
export function formatDavHttpError(
  status: number,
  statusText: string,
  body = '',
): string {
  const detail = body.trim().replace(/\s+/g, ' ').slice(0, 240);
  const explained = explainDavHttpStatus(status, detail);
  if (explained) return explained;
  return detail
    ? `WebDAV ${status} ${statusText}: ${detail}`
    : `WebDAV ${status} ${statusText}`;
}

function explainDavHttpStatus(status: number, detail: string): string | null {
  switch (status) {
    case 401:
      return detail
        ? `Authentication failed (401): wrong username/password, or login required. ${detail}`
        : 'Authentication failed (401): wrong username/password, or the server requires login (anonymous not allowed).';
    case 403:
      return detail
        ? `Access denied (403): ${detail}`
        : 'Access denied (403): credentials were rejected or this account cannot access the URL.';
    case 404:
      return detail
        ? `Not found (404): check the WebDAV URL path. ${detail}`
        : 'Not found (404): check the WebDAV URL path.';
    case 405:
      return 'Method not allowed (405): this URL does not support WebDAV PROPFIND (wrong path or not a WebDAV endpoint).';
    case 423:
      return 'Locked (423): the resource is locked on the server.';
    case 501:
      return 'Not implemented (501): the server does not support this WebDAV method.';
    case 502:
    case 503:
    case 504:
      return explainGatewayStatus(status, detail);
    default:
      return null;
  }
}

function explainGatewayStatus(status: number, detail: string): string {
  const d = detail.toLowerCase();
  if (/econnrefused|connection refused/.test(d)) {
    return `Server unreachable (${status}): connection refused — wrong host/port, or nothing is listening.`;
  }
  if (/enotfound|getaddrinfo|dns/.test(d)) {
    return `Server unreachable (${status}): DNS lookup failed — check the hostname.`;
  }
  if (/etimedout|timeout|aborted|econnreset/.test(d)) {
    return `Server unreachable (${status}): connection timed out or was reset.`;
  }
  if (/enetunreach|ehostunreach/.test(d)) {
    return `Server unreachable (${status}): network unreachable from this device.`;
  }
  if (/cert|ssl|tls|unable to verify/.test(d)) {
    return `TLS/SSL error (${status}): ${detail || 'certificate problem'}.`;
  }
  if (!detail || /^fetch failed$/i.test(detail)) {
    return `Server unreachable (${status}): could not connect — check the URL, LAN reachability, and that the server is running.`;
  }
  if (/upstream unreachable/i.test(detail)) {
    return `Server unreachable (${status}): ${detail}`;
  }
  return `Server unreachable (${status}): ${detail}`;
}

function basicAuthHeader(username: string, password: string): string {
  const token =
    typeof btoa === 'function'
      ? btoa(`${username}:${password}`)
      : Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
  return `Basic ${token}`;
}

export class DavClient {
  readonly baseUrl: string;
  private readonly transport: DavTransport;
  private authHeader: string | null = null;

  constructor(options: DavClientOptions) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl);
    this.transport = options.transport ?? fetch.bind(globalThis);
    if (options.auth) {
      this.setAuth(options.auth.username, options.auth.password);
    }
  }

  setAuth(username: string, password: string): void {
    // Empty password → no Authorization header (browser Basic cache / anonymous).
    if (password == null || String(password).length === 0) {
      this.authHeader = null;
      return;
    }
    this.authHeader = basicAuthHeader(username || '', password);
  }

  clearAuth(): void {
    this.authHeader = null;
  }

  url(path = '/'): string {
    return joinDavUrl(this.baseUrl, path);
  }

  async request(
    method: string,
    pathOrUrl: string,
    init: RequestInit = {},
  ): Promise<Response> {
    const url = /^https?:\/\//i.test(pathOrUrl)
      ? pathOrUrl
      : this.url(pathOrUrl);
    const headers = new Headers(init.headers);
    if (this.authHeader && !headers.has('Authorization')) {
      headers.set('Authorization', this.authHeader);
    }
    // Lets same-origin DAV proxy route to this client's base (not only the
    // last-connected session) — needed for multi-server tag browse, etc.
    if (!headers.has('X-WebDAV-Client-Base')) {
      headers.set('X-WebDAV-Client-Base', this.baseUrl);
    }
    const next: RequestInit = { ...init, method, headers };
    // Chromium requires `duplex: 'half'` to stream a ReadableStream request body.
    // Blob/File/ArrayBuffer uploads (normal upload queue) never hit this branch.
    if (
      typeof ReadableStream !== 'undefined' &&
      init.body instanceof ReadableStream
    ) {
      (next as RequestInit & { duplex?: string }).duplex = 'half';
    }
    const response = await this.transport(url, next);
    return response;
  }

  private async ensureOk(response: Response): Promise<Response> {
    if (response.ok || response.status === 207) return response;
    const body = await response.text().catch(() => '');
    throw new DavError(response.status, response.statusText, body);
  }

  async list(path = '/', depth: 0 | 1 = 1, signal?: AbortSignal): Promise<DavListing> {
    const url = ensureCollectionUrl(this.url(path));
    // Depth 0 (stat/Properties): never reuse a cached body. Depth 1 listings may
    // revalidate (`no-cache`) — avoids stale max-age without forcing no-store.
    const cacheMode: RequestCache = depth === 0 ? 'no-store' : 'no-cache';
    const response = await this.request('PROPFIND', url, {
      cache: cacheMode,
      headers: {
        Depth: String(depth),
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': depth === 0 ? 'no-store' : 'no-cache',
      },
      body: PROPFIND_LISTING_XML,
      signal,
    });
    await this.ensureOk(response);
    const xml = await response.text();
    return parsePropfindXml(url, xml, this.baseUrl);
  }

  /**
   * RFC 6578 incremental collection sync. Pass `syncToken` from a prior listing;
   * omit for an initial sync (all direct children).
   */
  async syncCollection(
    path = '/',
    syncToken?: string | null,
    signal?: AbortSignal,
  ): Promise<SyncCollectionResult> {
    const url = ensureCollectionUrl(this.url(path));
    const response = await this.request('REPORT', url, {
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'no-store',
      },
      body: syncCollectionXml(syncToken),
      signal,
    });
    await this.ensureOk(response);
    const xml = await response.text();
    return parseSyncCollectionXml(url, xml, this.baseUrl);
  }

  /** Merge a sync-collection delta into an existing listing snapshot. */
  mergeListingDelta(base: DavListing, delta: SyncCollectionResult): DavListing {
    return mergeListingDelta(base, delta);
  }

  async stat(path: string, signal?: AbortSignal): Promise<DavResource | null> {
    const listing = await this.list(path, 0, signal);
    return listing.self;
  }

  async get(path: string, signal?: AbortSignal): Promise<Response> {
    const response = await this.request('GET', path, {
      signal,
      // Preview/editor reloads must not reuse a stale browser HTTP cache (esp. text/markdown).
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
    });
    return this.ensureOk(response);
  }

  /** True if the resource exists (PROPFIND Depth 0). */
  async exists(path: string, signal?: AbortSignal): Promise<boolean> {
    try {
      await this.stat(path, signal);
      return true;
    } catch (e) {
      if (e instanceof DavError && (e.status === 404 || e.status === 410)) return false;
      throw e;
    }
  }

  async put(
    path: string,
    body: BodyInit,
    options: DavPutOptions = {},
  ): Promise<Response> {
    const prepared = this.preparePut(path, options);
    const response = await this.request('PUT', prepared.url, {
      body,
      headers: prepared.headers,
      signal: options.signal,
    });
    return this.ensureOk(response);
  }

  /**
   * Absolute URL + headers for an out-of-band PUT (e.g. desktop native
   * streaming upload that bypasses the JS HTTP plugin IPC).
   */
  preparePut(
    path: string,
    options: DavPutOptions = {},
  ): { url: string; headers: Record<string, string> } {
    const url = this.url(path);
    const headers: Record<string, string> = {
      'X-WebDAV-Client-Base': this.baseUrl,
    };
    if (this.authHeader) headers.Authorization = this.authHeader;
    if (options.contentType) headers['Content-Type'] = options.contentType;
    if (options.etag) headers['If-Match'] = options.etag;
    if (options.overwrite === false) headers.Overwrite = 'F';
    if (
      options.contentLength != null &&
      Number.isFinite(options.contentLength) &&
      options.contentLength >= 0
    ) {
      headers['Content-Length'] = String(Math.floor(options.contentLength));
    }
    return { url, headers };
  }

  /** Absolute URL + auth headers for an out-of-band GET (desktop native download). */
  prepareGet(path: string): { url: string; headers: Record<string, string> } {
    const url = this.url(path);
    const headers: Record<string, string> = {
      'X-WebDAV-Client-Base': this.baseUrl,
    };
    if (this.authHeader) headers.Authorization = this.authHeader;
    return { url, headers };
  }

  async delete(path: string, signal?: AbortSignal): Promise<void> {
    const response = await this.request('DELETE', path, { signal });
    await this.ensureOk(response);
  }

  async mkcol(path: string, signal?: AbortSignal): Promise<void> {
    const url = ensureCollectionUrl(this.url(path));
    const response = await this.request('MKCOL', url, { signal });
    await this.ensureOk(response);
  }

  async move(
    fromPath: string,
    toPath: string,
    options: DavMoveCopyOptions = {},
  ): Promise<void> {
    await this.relocate('MOVE', fromPath, toPath, options);
  }

  async copy(
    fromPath: string,
    toPath: string,
    options: DavMoveCopyOptions = {},
  ): Promise<void> {
    await this.relocate('COPY', fromPath, toPath, options);
  }

  private async relocate(
    method: 'MOVE' | 'COPY',
    fromPath: string,
    toPath: string,
    options: DavMoveCopyOptions,
  ): Promise<void> {
    const destination = this.url(toPath);
    const response = await this.request(method, fromPath, {
      headers: {
        Destination: destination,
        Overwrite: options.overwrite === false ? 'F' : 'T',
      },
      signal: options.signal,
    });
    await this.ensureOk(response);
  }

  /** OPTIONS — useful for capability probes later. */
  async options(path = '/', signal?: AbortSignal): Promise<Response> {
    return this.request('OPTIONS', path, { signal });
  }

  /** Depth-0 meta PROPFIND (quota, etag, …). */
  async propfindMeta(path: string, signal?: AbortSignal): Promise<string> {
    const response = await this.request('PROPFIND', path, {
      headers: {
        Depth: '0',
        'Content-Type': 'application/xml; charset=utf-8',
      },
      body: PROPFIND_META_XML,
      signal,
    });
    await this.ensureOk(response);
    return response.text();
  }
}

export function createDavClient(options: DavClientOptions): DavClient {
  return new DavClient(options);
}
