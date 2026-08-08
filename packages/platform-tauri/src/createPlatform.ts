import type { DavAuth } from '@webdav-client/core';
import { joinDavUrl, normalizeBaseUrl } from '@webdav-client/core';
import {
  DEFAULT_APP_NAME,
  DEFAULT_AUTHOR_LABEL,
  DEFAULT_AUTHOR_URL,
  DEFAULT_FEEDBACK_EMAIL,
  DEFAULT_REPO_URL,
  type AppConfig,
  type Platform,
} from '@webdav-client/platform-api';
import { openUrl } from '@tauri-apps/plugin-opener';
import { openLocalFile, saveLocalFile, createPreviewUrl, dragOutFiles, downloadUrlToFile } from './openLocalFile.js';
import {
  uploadFile,
  uploadFromPath,
  expandUploadPaths,
  pickUploadPaths,
  listenOsFileDrop,
} from './uploadFile.js';
import { createKeyringSecrets } from './secrets.js';
import { createTauriTransport } from './transport.js';

export interface CreateTauriPlatformOptions {
  config?: AppConfig;
}

function createAuthHeader(auth: DavAuth): string {
  return `Basic ${btoa(`${auth.username}:${auth.password}`)}`;
}

/**
 * Desktop Platform: native HTTP + OS keychain. Same UI as web.
 * Call once at app boot (async — loads HTTP plugin).
 */
export async function createTauriPlatform(
  options: CreateTauriPlatformOptions = {},
): Promise<Platform> {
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

  let targetBase = config.davBaseUrl ? normalizeBaseUrl(config.davBaseUrl) : '';
  const davTransport = await createTauriTransport();

  return {
    config,
    davTransport,
    secrets: createKeyringSecrets(),
    shell: {
      kind: 'desktop',
      os: navigator.platform,
      async openExternal(url) {
        await openUrl(url);
      },
      openLocalFile,
      saveLocalFile,
      downloadUrlToFile,
      createPreviewUrl,
      dragOutFiles,
      uploadFile,
      uploadFromPath,
      expandUploadPaths,
      pickUploadPaths,
      listenOsFileDrop,
    },
    // LocalFs wired when sync lands (@tauri-apps/plugin-dialog + fs).
    resolveDavUrl(base, path = '/') {
      const root = base || targetBase;
      if (!root) throw new Error('DAV base URL is not set');
      return joinDavUrl(root, path);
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
