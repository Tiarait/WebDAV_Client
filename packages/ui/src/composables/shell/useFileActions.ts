import {
  joinPath,
  pathBasename,
  pathParent,
  type DavResource,
} from '@webdav-client/core';
import type { TransferMode } from '../useDragTransfer.js';
import { nextFreePath } from '../../dav/conflictTransfer.js';
import { ensureDirPath } from '../../dav/paths.js';
import { t } from '../../i18n/index.js';
import type { DragDropMeta } from '../useDragTransfer.js';
import { ensureDirSlash } from '../../tree/types.js';
import { errorMessage } from '../../format.js';
import { runClipboardPaste } from './fileActionsPaste.js';
import {
  relocateApply as runRelocateApply,
  relocateCancel as runRelocateCancel,
  requestRelocateMove,
  requestRelocateSelection,
} from './fileActionsRelocate.js';
import {
  openTransferPlan,
  transferPlanApply as runTransferPlanApply,
  transferPlanCancel as runTransferPlanCancel,
} from './fileActionsTransfer.js';
import {
  emptyTransferPlan,
  fileActionsHelpers,
  type FileActionsDeps,
  type ItemsSource,
  type PasteDest,
  type RelocateState,
  type TransferPlanState,
} from './fileActionsTypes.js';
import { enqueueDeleteBatch } from './fileActionsDelete.js';

export type {
  FileActionsDeps,
  ItemsSource,
  PasteDest,
  RelocateState,
  TransferPlanState,
};
export { emptyTransferPlan };

/**
 * File operation handlers (copy/cut/paste/move/rename/mkdir/delete/download)
 * shared by keyboard shortcuts, context menus, and drag & drop.
 *
 * Paste / relocate / transfer-plan runners live in sibling modules.
 */
export function useFileActions(deps: FileActionsDeps) {
  const {
    dav,
    dialogs,
    toast,
    clipboard,
    selection,
    listingItems,
    downloadItems,
    activeServerId,
  } = deps;
  const { clearSelections } = fileActionsHelpers(deps);

  function stageCopyItems(list: DavResource[], serverId?: string | null) {
    const sid = serverId ?? activeServerId();
    if (!sid) return;
    clipboard.stage('copy', list, sid);
    clearSelections();
    toast.show(
      list.length === 1
        ? t('Copied “%s”', list[0]!.name)
        : t('Copied %d items', list.length),
    );
  }

  function stageCutItems(list: DavResource[], serverId?: string | null) {
    const sid = serverId ?? activeServerId();
    if (!sid) return;
    clipboard.stage('cut', list, sid);
    clearSelections();
    toast.show(
      list.length === 1 ? t('Cut “%s”', list[0]!.name) : t('Cut %d items', list.length),
    );
  }

  async function onPaste() {
    await runClipboardPaste(deps);
  }

  function requestMove(item: DavResource) {
    requestRelocateMove(deps, item);
  }

  function onSelMove() {
    requestRelocateSelection(deps);
  }

  function relocateCancel() {
    runRelocateCancel(deps);
  }

  async function relocateApply(payload: {
    destFolder: string;
    mode: 'move' | 'copy';
  }) {
    await runRelocateApply(deps, payload);
  }

  async function requestRename(item: DavResource) {
    const client = dav.session.value?.client;
    if (!client) return;
    const value = await dialogs.prompt({
      title: t('Rename'),
      defaultValue: item.name,
      okLabel: t('Confirm'),
      icon: 'edit',
    });
    if (!value?.trim() || value.trim() === item.name) return;

    let nextName = value.trim();
    const parent = pathParent(item.path) || '/';
    const folder = ensureDirSlash(parent);
    let overwrite = false;

    try {
      const dest = ensureDirPath(joinPath(parent, nextName), item.isDir);
      const srcKey = (item.path || '').replace(/\/+$/, '') || '/';
      const destKey = dest.replace(/\/+$/, '') || '/';
      if (srcKey === destKey) return;

      if (await client.exists(dest)) {
        const action = await dialogs.pickAction(
          t('File "%s" already exists in destination.', nextName),
          {
            title: t('File exists'),
            icon: 'warning',
            actions: [
              { id: 'skip', label: t('Cancel') },
              { id: 'rename', label: t('Rename') },
              { id: 'replace', label: t('Replace'), primary: true },
            ],
          },
        );
        if (!action || action === 'skip') return;
        if (action === 'rename') {
          const alt = await nextFreePath(client, folder, nextName, item.isDir);
          if (!alt) {
            toast.error(t('File "%s" already exists in destination.', nextName));
            return;
          }
          nextName = pathBasename(alt) || nextName;
        } else {
          overwrite = true;
        }
      }
    } catch (e) {
      toast.error(errorMessage(e));
      return;
    }

    const ok = await dav.renameItemTo(item, nextName, { overwrite });
    if (ok) toast.show(t('Renamed to “%s”', nextName));
    else if (dav.error.value) toast.error(dav.error.value);
  }

  async function requestMkdir() {
    const client = dav.session.value?.client;
    if (!client) return;
    const value = await dialogs.prompt({
      title: t('New folder'),
      defaultValue: '',
      okLabel: t('Create'),
      icon: 'mkdir',
    });
    if (!value?.trim()) return;
    let name = value.trim();
    try {
      const dest = ensureDirPath(joinPath(dav.path.value, name), true);
      if (await client.exists(dest)) {
        const action = await dialogs.pickAction(
          t('File "%s" already exists in destination.', name),
          {
            title: t('File exists'),
            icon: 'warning',
            actions: [
              { id: 'skip', label: t('Cancel') },
              { id: 'rename', label: t('Rename'), primary: true },
            ],
          },
        );
        if (!action || action === 'skip') return;
        const alt = await nextFreePath(
          client,
          ensureDirSlash(dav.path.value),
          name,
          true,
        );
        if (!alt) {
          toast.error(t('File "%s" already exists in destination.', name));
          return;
        }
        name = pathBasename(alt) || name;
      }
    } catch (e) {
      toast.error(errorMessage(e));
      return;
    }
    await dav.mkdir(name);
    if (dav.error.value) toast.error(dav.error.value);
  }

  async function requestMkfile() {
    const client = dav.session.value?.client;
    if (!client) return;
    const value = await dialogs.prompt({
      title: t('New file'),
      defaultValue: '',
      okLabel: t('Create'),
      icon: 'mkfile',
    });
    if (!value?.trim()) return;
    let name = value.trim();
    try {
      const dest = ensureDirPath(joinPath(dav.path.value, name), false);
      if (await client.exists(dest)) {
        const action = await dialogs.pickAction(
          t('File "%s" already exists in destination.', name),
          {
            title: t('File exists'),
            icon: 'warning',
            actions: [
              { id: 'skip', label: t('Cancel') },
              { id: 'rename', label: t('Rename'), primary: true },
            ],
          },
        );
        if (!action || action === 'skip') return;
        const alt = await nextFreePath(
          client,
          ensureDirSlash(dav.path.value),
          name,
          false,
        );
        if (!alt) {
          toast.error(t('File "%s" already exists in destination.', name));
          return;
        }
        name = pathBasename(alt) || name;
      }
    } catch (e) {
      toast.error(errorMessage(e));
      return;
    }
    await dav.mkfile(name);
    if (dav.error.value) toast.error(dav.error.value);
  }

  async function onSelDelete() {
    const list = selection.selectedItems(listingItems.value);
    if (!list.length) return;
    const client = dav.session.value?.client;
    if (!client) return;
    const { afterTransfer, clearSelections } = fileActionsHelpers(deps);
    const queued = await enqueueDeleteBatch(
      {
        queue: deps.crossServerQueue,
        confirm: dialogs.confirm,
        pickAction: dialogs.pickAction,
        adaptBrowserPut: deps.adaptBrowserPut,
      },
      {
        client,
        items: list,
        onDone: async () => {
          clearSelections();
          await afterTransfer();
        },
      },
    );
    if (queued === 'queued' || queued === 'canceled') return;
    const ok = await dav.deleteItems(list, { alreadyConfirmed: true });
    if (ok) {
      toast.show(
        list.length === 1
          ? t('Deleted “%s”', list[0]!.name)
          : t('Deleted %d items', list.length),
      );
      selection.clear();
    } else if (dav.error.value) toast.error(dav.error.value);
  }

  async function onSelDownload() {
    const list = selection.selectedItems(listingItems.value);
    if (!list.length) return;
    const started = await downloadItems(list);
    if (started) selection.clear();
  }

  function onDragDrop(
    list: DavResource[],
    destPath: string,
    mode: TransferMode,
    meta?: DragDropMeta,
  ) {
    openTransferPlan(deps, list, destPath, mode, meta);
  }

  function transferPlanCancel() {
    runTransferPlanCancel(deps);
  }

  async function transferPlanApply(payload: {
    mode: 'move' | 'copy';
    entries: DavResource[];
  }) {
    await runTransferPlanApply(deps, payload);
  }

  return {
    stageCopyItems,
    stageCutItems,
    onPaste,
    requestMove,
    onSelMove,
    relocateCancel,
    relocateApply,
    requestRename,
    requestMkdir,
    requestMkfile,
    onSelDelete,
    onSelDownload,
    onDragDrop,
    transferPlanCancel,
    transferPlanApply,
  };
}
