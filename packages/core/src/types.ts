/** Fetch-like transport — browser, Node, Tauri, or CLI proxy. */
export type DavTransport = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export interface DavAuth {
  username: string;
  password: string;
}

export interface DavClientOptions {
  /** Absolute WebDAV root, e.g. `https://host/dav/` */
  baseUrl: string;
  auth?: DavAuth;
  /** Defaults to global `fetch` */
  transport?: DavTransport;
}

export interface DavResource {
  href: string;
  path: string;
  name: string;
  isDir: boolean;
  size: number | null;
  mime: string | null;
  etag: string | null;
  modified: Date | null;
  created: Date | null;
  permissions: string | null;
  childCount: number | null;
  /** OwnCloud/NC-compatible; true when server can serve GET ?preview=1. */
  hasPreview: boolean | null;
  quotaAvailable: number | null;
  quotaUsed: number | null;
}

export interface DavListing {
  path: string;
  self: DavResource | null;
  items: DavResource[];
  /** RFC 6578 collection sync-token from the last listing/sync. */
  syncToken?: string | null;
}

export interface SyncCollectionResult {
  path: string;
  self: DavResource | null;
  changed: DavResource[];
  deletedPaths: string[];
  syncToken: string | null;
}

export interface DavPutOptions {
  /** If-Match / conditional write */
  etag?: string;
  contentType?: string;
  overwrite?: boolean;
  signal?: AbortSignal;
  /**
   * When streaming a known-length body (cross-server GET→PUT), set so the
   * server receives `Content-Length` instead of chunked encoding.
   */
  contentLength?: number;
}

export interface DavMoveCopyOptions {
  overwrite?: boolean;
  signal?: AbortSignal;
}
