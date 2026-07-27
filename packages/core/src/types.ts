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
  quotaAvailable: number | null;
  quotaUsed: number | null;
}

export interface DavListing {
  path: string;
  self: DavResource | null;
  items: DavResource[];
}

export interface DavPutOptions {
  /** If-Match / conditional write */
  etag?: string;
  contentType?: string;
  overwrite?: boolean;
  signal?: AbortSignal;
}

export interface DavMoveCopyOptions {
  overwrite?: boolean;
  signal?: AbortSignal;
}
