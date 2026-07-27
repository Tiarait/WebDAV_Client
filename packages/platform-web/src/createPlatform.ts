import type { DavAuth } from '@webdav-client/core';
import { joinDavUrl, normalizeBaseUrl } from '@webdav-client/core';
import {
  DEFAULT_APP_NAME,
  DEFAULT_AUTHOR_LABEL,
  DEFAULT_AUTHOR_URL,
  DEFAULT_FEEDBACK_EMAIL,
  type AppConfig,
  type Platform,
} from '@webdav-client/platform-api';
import { createMemorySecrets } from './secrets.js';
import { createDirectTransport, createProxyTransport } from './transport.js';

export interface WebPlatform extends Platform {
  setDavBaseUrl(url: string): void;
  getDavBaseUrl(): string;
}

export interface CreateWebPlatformOptions {
  config?: AppConfig;
}

function createAuthHeader(auth: DavAuth): string {
  return `Basic ${btoa(`${auth.username}:${auth.password}`)}`;
}

export function createWebPlatform(options: CreateWebPlatformOptions = {}): WebPlatform {
  const config: AppConfig = {
    uiBase: '/',
    useDavProxy: false,
    appName: DEFAULT_APP_NAME,
    authorLabel: DEFAULT_AUTHOR_LABEL,
    authorUrl: DEFAULT_AUTHOR_URL,
    feedbackEmail: DEFAULT_FEEDBACK_EMAIL,
    ...options.config,
  };

  let targetBase = config.davBaseUrl ? normalizeBaseUrl(config.davBaseUrl) : '';

  const getTargetBase = () => {
    if (!targetBase) throw new Error('DAV base URL is not set');
    return targetBase;
  };

  return {
    config,
    davTransport: config.useDavProxy
      ? createProxyTransport(getTargetBase)
      : createDirectTransport(),
    secrets: createMemorySecrets(),
    shell: {
      kind: config.useDavProxy ? 'cli-hosted' : 'web',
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
      return joinDavUrl(base || getTargetBase(), path);
    },
    createAuthHeader,
    setDavBaseUrl(url: string) {
      targetBase = normalizeBaseUrl(url);
    },
    getDavBaseUrl() {
      return targetBase;
    },
  };
}
