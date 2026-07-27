import { parsePropfindXml } from './listing.js';
import {
  ensureCollectionUrl,
  joinDavUrl,
  normalizeBaseUrl,
} from './paths.js';
import { PROPFIND_LISTING_XML, PROPFIND_META_XML } from './props.js';
import type {
  DavClientOptions,
  DavListing,
  DavMoveCopyOptions,
  DavPutOptions,
  DavResource,
  DavTransport,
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

export function formatDavHttpError(
  status: number,
  statusText: string,
  body = '',
): string {
  const snippet = body.trim().slice(0, 200);
  return snippet
    ? `WebDAV ${status} ${statusText}: ${snippet}`
    : `WebDAV ${status} ${statusText}`;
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
    this.authHeader = basicAuthHeader(username, password);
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
    const response = await this.transport(url, { ...init, method, headers });
    return response;
  }

  private async ensureOk(response: Response): Promise<Response> {
    if (response.ok || response.status === 207) return response;
    const body = await response.text().catch(() => '');
    throw new DavError(response.status, response.statusText, body);
  }

  async list(path = '/', depth: 0 | 1 = 1, signal?: AbortSignal): Promise<DavListing> {
    const url = ensureCollectionUrl(this.url(path));
    const response = await this.request('PROPFIND', url, {
      headers: {
        Depth: String(depth),
        'Content-Type': 'application/xml; charset=utf-8',
      },
      body: PROPFIND_LISTING_XML,
      signal,
    });
    await this.ensureOk(response);
    const xml = await response.text();
    return parsePropfindXml(url, xml, this.baseUrl);
  }

  async stat(path: string, signal?: AbortSignal): Promise<DavResource | null> {
    const listing = await this.list(path, 0, signal);
    return listing.self;
  }

  async get(path: string, signal?: AbortSignal): Promise<Response> {
    const response = await this.request('GET', path, { signal });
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
