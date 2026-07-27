import type { DavAuth, DavTransport } from '@webdav-client/core';

export type PlatformKind = 'web' | 'desktop' | 'cli-hosted';

/** Same-origin WebDAV reverse-proxy prefix (CLI / BFF). */
export const DAV_PROXY_PREFIX = '/api/dav';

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

export interface AppConfig {
  /** Absolute or same-origin WebDAV root. Empty → user picks in Connect. */
  davBaseUrl?: string;
  /** When true, browser traffic goes through `/api/dav` proxy (CORS bypass). */
  useDavProxy?: boolean;
  /** Public path prefix for the SPA (Vite `base`), e.g. `/` or `/ui/`. */
  uiBase?: string;
  /** Window / document title */
  appName?: string;
  /** Semver shown in About (from app package.json at boot). */
  appVersion?: string;
  authorLabel?: string;
  authorUrl?: string;
  feedbackEmail?: string;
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
   * `false` if the user cancelled. Undefined on web.
   */
  downloadUrlToFile?(options: {
    url: string;
    headers: Record<string, string>;
    fileName: string;
    onProgress?: (pct: number) => void;
  }): Promise<boolean>;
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
  createAuthHeader(auth: DavAuth): string;
  /** Connect form / session — set remote DAV root for proxy transport. */
  setDavBaseUrl?(url: string): void;
  getDavBaseUrl?(): string;
}
