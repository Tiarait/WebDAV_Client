import { computed, ref, shallowRef } from 'vue';
import {
  createDavClient,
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

export interface DavSession {
  client: DavClient;
  baseUrl: string;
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

  async function refresh(client: DavClient, nextPath: string) {
    busy.value = true;
    error.value = null;
    try {
      const listing = await client.list(nextPath, 1);
      path.value = listing.path;
      items.value = listing.items;
      folderSelf.value = listing.self;
    } catch (e) {
      error.value = errorMessage(e);
    } finally {
      busy.value = false;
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
   */
  async function connect(
    url: string,
    username: string,
    password: string,
    opts: { path?: string } = {},
  ) {
    busy.value = true;
    error.value = null;
    try {
      const baseUrl = url.trim();
      if (!baseUrl) throw new Error(t('ConnectErrEmptyUrl'));
      platform.setDavBaseUrl?.(baseUrl);
      const client = createDavClient({
        baseUrl,
        auth: username ? { username, password } : undefined,
        transport: platform.davTransport,
      });
      const startPath = opts.path?.trim() || '/';
      await client.list('/', 1);
      session.value = { client, baseUrl };
      path.value = startPath;
      items.value = [];
      folderSelf.value = null;
      await refresh(client, startPath);
    } catch (e) {
      session.value = null;
      error.value = errorMessage(e);
      busy.value = false;
    }
  }

  function disconnect() {
    session.value = null;
    items.value = [];
    folderSelf.value = null;
    path.value = '/';
    error.value = null;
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
    await refresh(session.value.client, path.value);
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
    if (!session.value || item.isDir) return;
    busy.value = true;
    error.value = null;
    try {
      const res = await session.value.client.get(item.path);
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = item.name;
      a.click();
      URL.revokeObjectURL(objectUrl);
    } catch (e) {
      error.value = errorMessage(e);
    } finally {
      busy.value = false;
    }
  }

  async function downloadItems(list: DavResource[]): Promise<void> {
    for (const item of list) {
      if (!item.isDir) await downloadItem(item);
    }
  }

  async function deleteItem(item: DavResource): Promise<boolean> {
    return deleteItems([item]);
  }

  async function deleteItems(list: DavResource[]): Promise<boolean> {
    if (!session.value) return false;
    return transferOps.deleteItems(transferCtx(session.value.client), list);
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
