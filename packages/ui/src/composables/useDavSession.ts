import { computed, ref, shallowRef } from 'vue';
import {
  createDavClient,
  DavError,
  joinPath,
  pathParent,
  type DavClient,
  type DavResource,
} from '@webdav-client/core';
import type { Platform } from '@webdav-client/platform-api';
import { errorMessage } from '../format.js';
import { t } from '../i18n/index.js';
import * as conflictTransfer from '../dav/conflictTransfer.js';
import type { TransferItem, TransferMode, TransferOutcome } from '../dav/conflictTransfer.js';
import * as transferOps from '../dav/transferOps.js';
import type { TransferCtx } from '../dav/transferOps.js';
import type { AskAction, AskConfirm } from './useDialogs.js';
import { readHostUserName } from './hostUser.js';
import { clearListingThumbs } from '../listing/thumbLoader.js';
import { clearServerImageThumbs } from '../dav/serverThumbsState.js';
import { clearServerSyncCollection, refreshServerSyncCapability } from '../dav/serverSyncState.js';
import { fetchListing } from '../dav/fetchListing.js';
import {
  getCachedListing,
  invalidateListingCache,
  setCachedListing,
} from '../dav/listingCache.js';
import { assertReachableDavUrl } from './davUrlGuard.js';

function formatConnectError(err: unknown, platform: Platform): string {
  const raw = errorMessage(err);
  if (/ConnectErrLoopback/i.test(raw) || /127\.0\.0\.1 is this device|это это устройство|це цей пристрій/i.test(raw)) {
    return raw;
  }

  const loopbackFail =
    /127\.0\.0\.1|localhost|::1/i.test(raw) &&
    /502|failed to connect|proxy error|unreachable/i.test(raw);
  if (loopbackFail) {
    return `${t('ConnectErrLoopback')}. ${t('ConnectErrLoopbackHint')}`;
  }

  // DavError.message is already an English diagnostic (auth / unreachable / …).
  if (err instanceof DavError) {
    return err.message;
  }

  const networkish =
    /failed to fetch|networkerror|load failed|network request failed|cors|econnrefused|enotfound|etimedout|unreachable/i.test(
      raw,
    ) || (err instanceof TypeError && /fetch/i.test(raw));
  if (!networkish) return raw;

  // Native / desktop transport sometimes surfaces errno without DavError.
  if (/econnrefused|connection refused/i.test(raw)) {
    return 'Server unreachable: connection refused — wrong host/port, or nothing is listening.';
  }
  if (/enotfound|getaddrinfo|dns/i.test(raw)) {
    return 'Server unreachable: DNS lookup failed — check the hostname.';
  }
  if (/etimedout|timed out/i.test(raw)) {
    return 'Server unreachable: connection timed out.';
  }

  const kind = platform.config.davProxyKind;
  if (kind === 'webdav-fs' || kind === 'api-dav') {
    return `${t('ConnectErrNetwork')}. ${t('ConnectErrProxyHint')}`;
  }
  return `${t('ConnectErrCors')}. ${t('ConnectErrCorsHint')}`;
}
export interface DavSession {
  client: DavClient;
  baseUrl: string;
  /** Display / registry identity for this connection. */
  username: string;
}

export interface DavSessionOptions {
  /** Injected UI confirm — keeps session free of window.confirm for desktop. */
  confirm?: AskConfirm;
}

async function defaultConfirm(message: string): Promise<boolean> {
  return window.confirm(message);
}

export function useDavSession(platform: Platform, options: DavSessionOptions = {}) {
  const ask = options.confirm ?? defaultConfirm;
  const session = shallowRef<DavSession | null>(null);
  const path = ref('/');
  const items = ref<DavResource[]>([]);
  /** Depth-0 folder resource from the last listing (quota, permissions, …). */
  const folderSelf = ref<DavResource | null>(null);
  const error = ref<string | null>(null);
  const busy = ref(false);
  let listAbort: AbortController | null = null;

  async function refresh(
    client: DavClient,
    nextPath: string,
    opts?: { force?: boolean },
  ) {
    listAbort?.abort();
    const ac = new AbortController();
    listAbort = ac;

    const cached =
      !opts?.force ? getCachedListing(client.baseUrl, nextPath) : null;
    if (cached) {
      path.value = cached.path;
      items.value = cached.items;
      folderSelf.value = cached.self;
      busy.value = false;
    } else {
      busy.value = true;
    }
    error.value = null;
    try {
      const listing = await fetchListing(client, nextPath, {
        signal: ac.signal,
        cached,
        force: opts?.force,
      });
      if (ac.signal.aborted) return;
      path.value = listing.path;
      items.value = listing.items;
      folderSelf.value = listing.self;
      setCachedListing(client.baseUrl, listing);
    } catch (e) {
      if (ac.signal.aborted) return;
      const name = e instanceof Error ? e.name : '';
      if (name === 'AbortError') return;
      error.value = errorMessage(e);
    } finally {
      if (listAbort === ac) {
        busy.value = false;
        listAbort = null;
      }
    }
  }

  /** Snapshot of state transfer helpers need, bound to the live session. */
  function transferCtx(client: DavClient): TransferCtx {
    return { client, ask, path: path.value, busy, error, refresh };
  }

  /**
   * Connect and land on `opts.path` in one UI commit.
   * Auth is checked with a root PROPFIND that does not update listing state,
   * so switching servers / opening a pin does not flash `/` first.
   * @returns true when a new session was established for [url].
   */
  async function connect(
    url: string,
    username: string,
    password: string,
    opts: { path?: string } = {},
  ): Promise<boolean> {
    busy.value = true;
    error.value = null;
    try {
      const baseUrl = url.trim();
      if (!baseUrl) throw new Error(t('ConnectErrEmptyUrl'));
      assertReachableDavUrl(baseUrl);
      platform.setDavBaseUrl?.(baseUrl);
      // Only set Authorization when we have a password. Empty password + username
      // (e.g. WebDAV FS /config-js userName) would send `Basic user:` and override
      // the browser's cached Basic Auth → endless native login prompts.
      // Same-origin embed: omit the header and let the browser attach credentials.
      const hasPassword = password != null && String(password).length > 0;
      const trimmedUser = String(username || '').trim();
      const hostUser = readHostUserName();
      // Browser Basic Auth is the real identity when we omit Authorization.
      // Prefer /config-js userName over a stale localStorage "anonymous".
      const effectiveUser = hasPassword
        ? trimmedUser || hostUser
        : hostUser || trimmedUser;
      if (hostUser && platform.config) {
        platform.config.davUser = hostUser;
      }
      const client = createDavClient({
        baseUrl,
        auth: hasPassword ? { username: effectiveUser || '', password } : undefined,
        transport: platform.davTransport,
      });
      const startPath = opts.path?.trim() || '/';
      await client.list('/', 1);
      session.value = { client, baseUrl, username: effectiveUser };
      platform.syncProxyAuth?.({
        baseUrl,
        username: effectiveUser,
        password: hasPassword ? password : '',
      });
      await refreshServerSyncCapability({ client });
      path.value = startPath;
      items.value = [];
      folderSelf.value = null;
      await refresh(client, startPath);
      return true;
    } catch (e) {
      // Failed add/switch must not kick out an existing session (would flash the
      // empty-state connect form under the Add server overlay).
      if (session.value) {
        platform.setDavBaseUrl?.(session.value.baseUrl);
      } else {
        platform.syncProxyAuth?.(null);
      }
      error.value = formatConnectError(e, platform);
      busy.value = false;
      return false;
    }
  }

  function disconnect() {
    listAbort?.abort();
    listAbort = null;
    session.value = null;
    items.value = [];
    folderSelf.value = null;
    path.value = '/';
    error.value = null;
    platform.syncProxyAuth?.(null);
    clearListingThumbs();
    clearServerImageThumbs();
    clearServerSyncCollection();
    invalidateListingCache();
  }

  async function openPath(nextPath: string) {
    if (!session.value) return;
    await refresh(session.value.client, nextPath);
  }

  async function goHome() {
    if (!session.value) return;
    await refresh(session.value.client, '/');
  }

  async function reload() {
    if (!session.value) return;
    await refresh(session.value.client, path.value, { force: true });
  }

  async function mkdir(name: string) {
    if (!session.value || !name.trim()) return;
    busy.value = true;
    error.value = null;
    try {
      await session.value.client.mkcol(joinPath(path.value, name.trim()));
      await refresh(session.value.client, path.value);
    } catch (e) {
      error.value = errorMessage(e);
      busy.value = false;
    }
  }

  async function mkfile(name: string) {
    if (!session.value || !name.trim()) return;
    busy.value = true;
    error.value = null;
    try {
      await session.value.client.put(joinPath(path.value, name.trim()), new Blob([]), {
        contentType: 'application/octet-stream',
        overwrite: false,
      });
      await refresh(session.value.client, path.value);
    } catch (e) {
      error.value = errorMessage(e);
      busy.value = false;
    }
  }

  async function uploadFiles(files: FileList | File[]) {
    if (!session.value) return;
    const list = Array.from(files);
    if (!list.length) return;
    busy.value = true;
    error.value = null;
    try {
      for (const file of list) {
        await session.value.client.put(joinPath(path.value, file.name), file, {
          contentType: file.type || 'application/octet-stream',
        });
      }
      await refresh(session.value.client, path.value);
    } catch (e) {
      error.value = errorMessage(e);
      busy.value = false;
    }
  }

  async function downloadItem(item: DavResource) {
    // Prefer the transfer-dock queue (stream / native URL). Kept as a thin
    // single-file helper for callers that have not been wired to the queue yet.
    if (!session.value || item.isDir) return;
    const prepared = session.value.client.prepareGet(item.path);
    const a = document.createElement('a');
    a.href = prepared.url;
    a.download = item.name;
    a.rel = 'noopener';
    a.click();
  }

  async function downloadItems(list: DavResource[]): Promise<void> {
    for (const item of list) {
      if (!item.isDir) await downloadItem(item);
    }
  }

  async function deleteItem(item: DavResource): Promise<boolean> {
    return deleteItems([item]);
  }

  async function deleteItems(
    list: DavResource[],
    opts?: { alreadyConfirmed?: boolean },
  ): Promise<boolean> {
    if (!session.value) return false;
    return transferOps.deleteItems(transferCtx(session.value.client), list, opts);
  }

  async function renameItemTo(
    item: DavResource,
    nextName: string,
    options?: { overwrite?: boolean },
  ): Promise<boolean> {
    if (!session.value) return false;
    return transferOps.renameItemTo(
      transferCtx(session.value.client),
      item,
      nextName,
      options,
    );
  }

  async function moveItemsTo(list: DavResource[], destFolder: string): Promise<boolean> {
    if (!session.value) return false;
    return transferOps.moveItemsTo(transferCtx(session.value.client), list, destFolder);
  }

  async function copyItemsTo(list: DavResource[], destFolder: string): Promise<boolean> {
    if (!session.value) return false;
    return transferOps.copyItemsTo(transferCtx(session.value.client), list, destFolder);
  }

  async function moveItemTo(item: DavResource, destFolder: string): Promise<boolean> {
    return moveItemsTo([item], destFolder);
  }

  async function copyItemTo(item: DavResource, destFolder: string): Promise<boolean> {
    return copyItemsTo([item], destFolder);
  }

  /** Drag-and-drop / paste move or copy with per-conflict Skip/Rename/Replace. */
  async function transferWithConflicts(
    list: TransferItem[],
    destFolder: string,
    mode: TransferMode,
    pickAction: AskAction,
  ): Promise<TransferOutcome[]> {
    if (!session.value) return [];
    return conflictTransfer.runTransferPlan(
      { client: session.value.client, pickAction, path: path.value, busy, error, refresh },
      list,
      destFolder,
      mode,
    );
  }

  return {
    session,
    path,
    items,
    folderSelf,
    error,
    busy,
    parentPath: computed(() => pathParent(path.value)),
    connect,
    disconnect,
    openPath,
    goHome,
    reload,
    mkdir,
    mkfile,
    uploadFiles,
    downloadItem,
    downloadItems,
    deleteItem,
    deleteItems,
    renameItemTo,
    moveItemTo,
    copyItemTo,
    moveItemsTo,
    copyItemsTo,
    transferWithConflicts,
  };
}
