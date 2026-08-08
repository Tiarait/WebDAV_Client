import type { AppConfig } from '@webdav-client/platform-api';

/** Globals injected by WebDAV FS Ktor (`GET /config-js`). */
export interface ConfigJsGlobals {
  webdavFsServerId?: string;
  canLogout?: boolean;
  canViewLogs?: boolean;
  appName?: string;
  userName?: string;
  /** When true, host has `/webdav-proxy/` for external DAV (not `/api/dav`). */
  devWebdavProxy?: boolean;
  /** Optional absolute or same-origin DAV root; prefer `/` for builtin. */
  davBaseUrl?: string;
}

declare global {
  interface Window {
    webdavFsServerId?: string;
    canLogout?: boolean;
    canViewLogs?: boolean;
    appName?: string;
    userName?: string;
    devWebdavProxy?: boolean;
    davBaseUrl?: string;
  }
}

/** True when `/config-js` from WebDAV FS (or a compatible host) was loaded. */
export function isWebDavFsHost(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof window.webdavFsServerId === 'string'
    || typeof window.canLogout === 'boolean'
    || typeof window.devWebdavProxy === 'boolean';
}

export function readConfigJsGlobals(): ConfigJsGlobals {
  if (typeof window === 'undefined') return {};
  const out: ConfigJsGlobals = {};
  if (typeof window.webdavFsServerId === 'string') out.webdavFsServerId = window.webdavFsServerId;
  if (typeof window.canLogout === 'boolean') out.canLogout = window.canLogout;
  if (typeof window.canViewLogs === 'boolean') out.canViewLogs = window.canViewLogs;
  if (typeof window.appName === 'string' && window.appName) out.appName = window.appName;
  if (typeof window.userName === 'string') out.userName = window.userName;
  if (typeof window.devWebdavProxy === 'boolean') out.devWebdavProxy = window.devWebdavProxy;
  if (typeof window.davBaseUrl === 'string' && window.davBaseUrl.trim()) {
    out.davBaseUrl = window.davBaseUrl.trim();
  }
  return out;
}

/**
 * Map host `/config-js` into AppConfig.
 * Builtin DAV is always same-origin (`/` → `location.origin`) so port/host changes are safe.
 * External servers use Ktor `/webdav-proxy/` when `devWebdavProxy` is true (`davProxyKind: webdav-fs`).
 */
export function appConfigFromConfigJs(globals: ConfigJsGlobals = readConfigJsGlobals()): Partial<AppConfig> {
  if (!isWebDavFsHost() && !globals.davBaseUrl && globals.canLogout === undefined && !globals.appName) {
    return {};
  }

  const patch: Partial<AppConfig> = {};

  if (globals.appName) patch.appName = globals.appName;
  if (typeof globals.canLogout === 'boolean') patch.canLogout = globals.canLogout;
  if (typeof globals.userName === 'string' && globals.userName) patch.davUser = globals.userName;

  // Prefer explicit davBaseUrl from host; otherwise same-origin root for WebDAV FS.
  if (globals.davBaseUrl) {
    patch.davBaseUrl = globals.davBaseUrl;
  } else if (isWebDavFsHost()) {
    patch.davBaseUrl = '/';
  }

  if (isWebDavFsHost()) {
    patch.autoConnect = true;
    patch.builtinLocked = true;
    // Never use CLI `/api/dav` — APK serves `/webdav-proxy/` for external servers.
    // Only override proxy kind when host sets the flag; otherwise keep config.json.
    patch.useDavProxy = false;
    if (typeof globals.devWebdavProxy === 'boolean') {
      patch.davProxyKind = globals.devWebdavProxy ? 'webdav-fs' : 'none';
    }
  }

  return patch;
}

/** Merge file config.json with runtime `/config-js` (host wins). */
export function mergeAppConfig(fileConfig: AppConfig, hostPatch?: Partial<AppConfig>): AppConfig {
  const fromJs = hostPatch ?? appConfigFromConfigJs();
  return {
    ...fileConfig,
    ...fromJs,
    // Keep uiBase from the built SPA unless host somehow provides one later.
    uiBase: fileConfig.uiBase || fromJs.uiBase,
  };
}
