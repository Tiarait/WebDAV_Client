import type { DavAuth, DavTransport } from '@webdav-client/core';

export type PlatformKind = 'web' | 'desktop' | 'cli-hosted';

/** Same-origin WebDAV reverse-proxy prefix (CLI / BFF). */
export const DAV_PROXY_PREFIX = '/api/dav';

/** Same-origin proxy for external DAV on WebDAV FS (Ktor `/webdav-proxy/`). */
export const DAV_WEBDAVFS_PROXY_PREFIX = '/webdav-proxy';

/**
 * How the browser reaches remote WebDAV:
 * - `none` — direct `fetch` (CORS must allow)
 * - `api-dav` — CLI/BFF `/api/dav`
 * - `webdav-fs` — APK/host `/webdav-proxy` (builtin stays direct)
 */
export type DavProxyKind = 'none' | 'api-dav' | 'webdav-fs';

/**
 * Runtime config shared by web / desktop / sidecar.
 * Asset URLs use the host bundler `base` (Vite) — never hardcode `/~assets~/`.
 * Separate UI origin from DAV with `davBaseUrl` (or proxy).
 */

/** Product defaults — override via config.json / createPlatform options. */
export const DEFAULT_APP_NAME = 'WebDAV Client';
export const DEFAULT_AUTHOR_LABEL = 'TiarApps';
export const DEFAULT_AUTHOR_URL = 'https://tiarait.github.io/';
export const DEFAULT_FEEDBACK_EMAIL = 'tiar.develop@gmail.com';
/** Public source repository for the client. */
export const DEFAULT_REPO_URL = 'https://github.com/Tiarait/WebDAV_Client';

export interface AppConfig {
  /** Absolute or same-origin WebDAV root. Empty → user picks in Connect. */
  davBaseUrl?: string;
  /**
   * When true, browser traffic goes through `/api/dav` proxy (CORS bypass).
   * Prefer `davProxyKind`; if unset, `useDavProxy: true` maps to `api-dav`.
   */
  useDavProxy?: boolean;
  /**
   * Proxy mode. WebDAV FS APK embed uses `webdav-fs` so external servers go
   * through `/webdav-proxy/` while the builtin server stays same-origin direct.
   */
  davProxyKind?: DavProxyKind;
  /** Public path prefix for the SPA (Vite `base`), e.g. `/` or `/ui/`. */
  uiBase?: string;
  /** Window / document title */
  appName?: string;
  /** Semver shown in About (from app package.json at boot). */
  appVersion?: string;
  authorLabel?: string;
  authorUrl?: string;
  feedbackEmail?: string;
  /** GitHub (or other) source repo URL shown in About. */
  repoUrl?: string;
  /** If true and davBaseUrl is set, connect on launch (CLI --url). */
  autoConnect?: boolean;
  /** Prefill username for builtin / davBaseUrl server. */
  davUser?: string;
  /** Prefill password for builtin / davBaseUrl server (embed hosts). */
  davPassword?: string;
  /** Show Logout in the account menu (host Basic-Auth logout). */
  canLogout?: boolean;
  /**
   * When davBaseUrl is set, register it as a locked builtin server
   * (cannot be removed from the sidebar).
   */
  builtinLocked?: boolean;
}

/** Resolve proxy mode from `davProxyKind` / legacy `useDavProxy`. */
export function resolveDavProxyKind(
  config: Pick<AppConfig, 'davProxyKind' | 'useDavProxy'>,
): DavProxyKind {
  if (config.davProxyKind) return config.davProxyKind;
  if (config.useDavProxy) return 'api-dav';
  return 'none';
}

/**
 * Extra (non-builtin) servers need a reverse proxy on locked embed hosts.
 * Desktop / plain web (`builtinLocked` off) can still connect directly.
 */
export function canAddExtraServers(
  config: Pick<AppConfig, 'builtinLocked' | 'davProxyKind' | 'useDavProxy'>,
): boolean {
  if (config.builtinLocked && resolveDavProxyKind(config) === 'none') return false;
  return true;
}

export interface SecureStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Optional — present on desktop; undefined on plain web → hide sync UI. */
export interface LocalFs {
  pickFolder(): Promise<string | null>;
  readDir(path: string): Promise<string[]>;
  // Expanded later for sync
}

/** Result of streaming a remote URL to a local file (web FS Access / desktop). */
export interface DownloadToFileResult {
  /** Finished writing the full payload. */
  ok: boolean;
  /** User dismissed the save picker / dialog. */
  canceled?: boolean;
  /** Bytes committed on disk after this attempt (includes prior resume offset). */
  bytesWritten: number;
  /** Full object size when known (Content-Length / Content-Range). */
  totalBytes?: number | null;
  /** Desktop: absolute path for a later Range resume. */
  path?: string;
  /** Web FS Access: keep for append resume (same session). */
  fileHandle?: FileSystemFileHandle;
  error?: string;
}

export interface AppShell {
  openExternal(url: string): Promise<void>;
  /**
   * Open file bytes with the host default handler.
   * Web / CLI: blob URL in a new tab. Desktop: temp file + OS app.
   */
  openLocalFile(fileName: string, data: Blob | ArrayBuffer | Uint8Array): Promise<void>;
  /**
   * Persist file bytes via the host save flow.
   * Web: `<a download>`. Desktop: native Save dialog + write.
   * @returns `false` if the user cancelled the save dialog.
   */
  saveLocalFile(fileName: string, data: Blob | ArrayBuffer | Uint8Array): Promise<boolean>;
  /**
   * Desktop only: Save dialog + stream HTTP GET straight to disk (no JS buffer).
   * Pass `resumePath` + `resumeFrom` to append via HTTP Range (no new dialog).
   * `canceled: true` if the user dismissed the save dialog.
   */
  downloadUrlToFile?(options: {
    url: string;
    headers: Record<string, string>;
    fileName: string;
    onProgress?: (pct: number) => void;
    signal?: AbortSignal;
    /** Absolute path from a previous attempt (skip Save dialog). */
    resumePath?: string;
    /** Bytes already on disk → `Range: bytes={n}-`. */
    resumeFrom?: number;
    /** Skip Save dialog — write under OS temp (Open with default app). */
    toTemp?: boolean;
    /** After a successful write, open with the OS default handler. */
    openAfter?: boolean;
  }): Promise<DownloadToFileResult>;
  /**
   * Web: stream GET to a user-picked file (File System Access) when available;
   * otherwise hand off to the browser download manager (same-origin / cookie auth).
   * Pass `fileHandle` + `resumeFrom` to append via HTTP Range (no new picker).
   */
  streamDownloadToFile?(options: {
    url: string;
    headers: Record<string, string>;
    fileName: string;
    signal?: AbortSignal;
    onProgress?: (pct: number) => void;
    /** Handle from a previous attempt (skip save picker). */
    fileHandle?: FileSystemFileHandle;
    /** Bytes already on disk → `Range: bytes={n}-`. */
    resumeFrom?: number;
  }): Promise<DownloadToFileResult>;
  /**
   * Build a URL the webview can load for in-app preview.
   * Web: blob URL (caller should revoke). Desktop: temp file + asset protocol
   * (needed for PDF — blob: iframes are unreliable in WKWebView/WebView2).
   */
  createPreviewUrl(
    fileName: string,
    data: Blob | ArrayBuffer | Uint8Array,
  ): Promise<{ url: string; revoke: () => void }>;
  /**
   * Desktop only: write files to OS temp and start a native drag-out
   * (Finder / Explorer). Call while the mouse button is still held.
   * Undefined on web.
   */
  dragOutFiles?(
    files: { name: string; data: Blob | ArrayBuffer | Uint8Array }[],
  ): Promise<void>;
  /**
   * Desktop only: stream a large `File` to the server in chunks via Rust
   * (used when we only have a browser File, e.g. `<input type=file>`).
   * Prefer `uploadFromPath` when a filesystem path is available.
   */
  uploadFile?(options: {
    file: File;
    url: string;
    headers: Record<string, string>;
    onProgress?: (pct: number) => void;
    signal?: AbortSignal;
  }): Promise<void>;
  /**
   * Desktop only: PUT directly from a local filesystem path (OS drag-drop /
   * file dialog). Full disk→network speed — no JS re-read of the file.
   */
  uploadFromPath?(options: {
    path: string;
    url: string;
    headers: Record<string, string>;
    contentType?: string;
    signal?: AbortSignal;
    onProgress?: (pct: number) => void;
  }): Promise<void>;
  /**
   * Desktop only: expand OS-drop paths (files + folders) for upload.
   */
  expandUploadPaths?(
    paths: string[],
  ): Promise<{ path: string; name: string; relativePath: string; size: number }[]>;
  /**
   * Desktop only: native open dialog (rfd) instead of HTML `<input type=file>`.
   * Returns absolute filesystem paths (empty if cancelled).
   */
  pickUploadPaths?(options?: { directory?: boolean }): Promise<string[]>;
  /**
   * Desktop only: subscribe to native OS file drag-drop (Tauri paths).
   * Returns an unsubscribe function.
   */
  listenOsFileDrop?(handlers: {
    onEnter?: () => void;
    onLeave?: () => void;
    onDrop: (paths: string[]) => void | Promise<void>;
  }): Promise<() => void>;
  kind: PlatformKind;
  os?: string;
}

export interface Platform {
  config: AppConfig;
  /** Transport for DavClient (may rewrite to proxy). */
  davTransport: DavTransport;
  secrets: SecureStore;
  shell: AppShell;
  localFs?: LocalFs;
  /** Build absolute DAV URL / proxy URL for a path. */
  resolveDavUrl(targetBase: string, path?: string): string;
  /**
   * Rewrite an absolute DAV URL (+ headers) for a browser XHR/fetch that must
   * hit same-origin proxy when configured (`/webdav-proxy`, `/api/dav`).
   */
  adaptBrowserDavRequest?(
    absoluteUrl: string,
    headers: Record<string, string>,
  ): { url: string; headers: Record<string, string> };
  createAuthHeader(auth: DavAuth): string;
  /** Connect form / session — set remote DAV root for proxy transport. */
  setDavBaseUrl?(url: string): void;
  getDavBaseUrl?(): string;
  /**
   * WebDAV FS `/webdav-proxy` cookie sync for media / cookie-auth paths.
   * Pass `null` to clear. No-op when not using `davProxyKind: 'webdav-fs'`.
   */
  syncProxyAuth?(
    session: {
      baseUrl: string;
      username?: string;
      password?: string;
    } | null,
  ): void;
}
