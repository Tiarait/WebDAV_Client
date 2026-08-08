import type { DavAuth } from '@webdav-client/core';
import { joinDavUrl, normalizeBaseUrl } from '@webdav-client/core';
import {
  DAV_PROXY_PREFIX,
  DEFAULT_APP_NAME,
  DEFAULT_AUTHOR_LABEL,
  DEFAULT_AUTHOR_URL,
  DEFAULT_FEEDBACK_EMAIL,
  DEFAULT_REPO_URL,
  resolveDavProxyKind,
  type AppConfig,
  type Platform,
} from '@webdav-client/platform-api';
import { createMemorySecrets } from './secrets.js';
import {
  createDirectTransport,
  createProxyTransport,
  createWebDavFsProxyTransport,
  resolveWebDavFsUrl,
} from './transport.js';
import {
  clearWebDavFsProxyCookies,
  syncWebDavFsProxyCookies,
  WEBDAVFS_TARGET_BASE_HEADER,
} from './webdavFsProxy.js';

export interface WebPlatform extends Platform {
  setDavBaseUrl(url: string): void;
  getDavBaseUrl(): string;
  syncProxyAuth(
    session: {
      baseUrl: string;
      username?: string;
      password?: string;
    } | null,
  ): void;
}

export interface CreateWebPlatformOptions {
  config?: AppConfig;
}

function createAuthHeader(auth: DavAuth): string {
  return `Basic ${btoa(`${auth.username}:${auth.password}`)}`;
}

/** Absolute or same-origin-relative (`/`, `/dav/`) → absolute base with trailing slash. */
export function resolvePlatformBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    return normalizeBaseUrl(trimmed);
  } catch {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'http://localhost';
    return normalizeBaseUrl(new URL(trimmed, origin).href);
  }
}

export { resolveDavProxyKind };

export function createWebPlatform(options: CreateWebPlatformOptions = {}): WebPlatform {
  const config: AppConfig = {
    uiBase: '/',
    useDavProxy: false,
    appName: DEFAULT_APP_NAME,
    authorLabel: DEFAULT_AUTHOR_LABEL,
    authorUrl: DEFAULT_AUTHOR_URL,
    feedbackEmail: DEFAULT_FEEDBACK_EMAIL,
    repoUrl: DEFAULT_REPO_URL,
    ...options.config,
  };

  const proxyKind = resolveDavProxyKind(config);
  // Keep legacy flag in sync for callers that only read useDavProxy.
  config.useDavProxy = proxyKind === 'api-dav';
  config.davProxyKind = proxyKind;

  let targetBase = config.davBaseUrl ? resolvePlatformBaseUrl(config.davBaseUrl) : '';
  if (config.davBaseUrl && targetBase) {
    // Keep config in sync with the resolved absolute URL (port-safe for embeds).
    config.davBaseUrl = targetBase;
  }

  const getTargetBase = () => {
    if (!targetBase) throw new Error('DAV base URL is not set');
    return targetBase;
  };

  const davTransport =
    proxyKind === 'api-dav'
      ? createProxyTransport(getTargetBase)
      : proxyKind === 'webdav-fs'
        ? createWebDavFsProxyTransport(getTargetBase)
        : createDirectTransport();

  function syncProxyAuth(
    session: {
      baseUrl: string;
      username?: string;
      password?: string;
    } | null,
  ): void {
    if (proxyKind !== 'webdav-fs') return;
    if (!session) {
      clearWebDavFsProxyCookies();
      return;
    }
    syncWebDavFsProxyCookies({
      baseUrl: session.baseUrl,
      username: session.username,
      password: session.password,
    });
  }

  return {
    config,
    davTransport,
    secrets: createMemorySecrets(),
    shell: {
      kind: proxyKind === 'api-dav' ? 'cli-hosted' : 'web',
      async openExternal(url) {
        window.open(url, '_blank', 'noopener,noreferrer');
      },
      async openLocalFile(fileName, data) {
        let blob: Blob;
        if (data instanceof Blob) {
          blob = data;
        } else if (data instanceof ArrayBuffer) {
          blob = new Blob([data]);
        } else {
          const copy = new Uint8Array(data.byteLength);
          copy.set(data);
          blob = new Blob([copy]);
        }
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank', 'noopener');
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        void fileName;
      },
      async saveLocalFile(fileName, data) {
        let blob: Blob;
        if (data instanceof Blob) {
          blob = data;
        } else if (data instanceof ArrayBuffer) {
          blob = new Blob([data]);
        } else {
          const copy = new Uint8Array(data.byteLength);
          copy.set(data);
          blob = new Blob([copy]);
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        URL.revokeObjectURL(url);
        return true;
      },
      async streamDownloadToFile(options) {
        const { streamOrBrowserDownload } = await import('./streamDownload.js');
        return streamOrBrowserDownload(options);
      },
      async createPreviewUrl(fileName, data) {
        let blob: Blob;
        if (data instanceof Blob) {
          blob = data;
        } else if (data instanceof ArrayBuffer) {
          blob = new Blob([data]);
        } else {
          const copy = new Uint8Array(data.byteLength);
          copy.set(data);
          blob = new Blob([copy]);
        }
        const url = URL.createObjectURL(blob);
        void fileName;
        return {
          url,
          revoke: () => URL.revokeObjectURL(url),
        };
      },
    },
    resolveDavUrl(base, path = '/') {
      const absolute = joinDavUrl(base || getTargetBase(), path);
      if (proxyKind === 'webdav-fs') {
        return resolveWebDavFsUrl(base || getTargetBase(), absolute);
      }
      return absolute;
    },
    adaptBrowserDavRequest(absoluteUrl, headers) {
      const nextHeaders = { ...headers };
      const clientBase =
        nextHeaders['X-WebDAV-Client-Base'] || targetBase || '';
      if (proxyKind === 'webdav-fs' && clientBase) {
        const url = resolveWebDavFsUrl(clientBase, absoluteUrl);
        if (url !== absoluteUrl) {
          nextHeaders[WEBDAVFS_TARGET_BASE_HEADER] = normalizeBaseUrl(clientBase);
          delete nextHeaders['X-WebDAV-Client-Base'];
        }
        return { url, headers: nextHeaders };
      }
      if (proxyKind === 'api-dav' && clientBase) {
        try {
          const abs = new URL(absoluteUrl, clientBase);
          const base = new URL(normalizeBaseUrl(clientBase));
          const basePath = base.pathname.replace(/\/+$/, '');
          let rel = abs.pathname;
          if (basePath && (rel === basePath || rel.startsWith(`${basePath}/`))) {
            rel = rel.slice(basePath.length) || '/';
          }
          if (!rel.startsWith('/')) rel = `/${rel}`;
          nextHeaders['X-WebDAV-Target-Base'] = normalizeBaseUrl(clientBase);
          delete nextHeaders['X-WebDAV-Client-Base'];
          return {
            url: `${DAV_PROXY_PREFIX}${rel}${abs.search}`,
            headers: nextHeaders,
          };
        } catch {
          return { url: absoluteUrl, headers: nextHeaders };
        }
      }
      return { url: absoluteUrl, headers: nextHeaders };
    },
    createAuthHeader,
    setDavBaseUrl(url) {
      targetBase = resolvePlatformBaseUrl(url);
    },
    getDavBaseUrl() {
      return targetBase;
    },
    syncProxyAuth,
  };
}
