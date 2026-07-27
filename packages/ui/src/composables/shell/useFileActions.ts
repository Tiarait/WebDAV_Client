import type { Ref } from 'vue';
import {
  joinPath,
  pathBasename,
  pathParent,
  type DavClient,
  type DavResource,
} from '@webdav-client/core';
import type { TransferMode } from '../useDragTransfer.js';
import type { useClipboard } from '../useClipboard.js';
import type { useDavSession } from '../useDavSession.js';
import type { useDialogs } from '../useDialogs.js';
import type { useSelection } from '../useSelection.js';
import type { useToast } from '../useToast.js';
import { runCrossServerTransferPlan } from '../../dav/crossServerTransfer.js';
import { nextFreePath, runTransferPlan } from '../../dav/conflictTransfer.js';
import { ensureDirPath } from '../../dav/paths.js';
import { t } from '../../i18n/index.js';
import { dropBlockedReason, type DragDropMeta } from '../useDragTransfer.js';
import { ensureDirSlash } from '../../tree/types.js';
import { errorMessage } from '../../format.js';

export interface RelocateState {
  open: boolean;
  mode: 'move' | 'copy';
  items: DavResource[];
}

/** Bottom sheet shown on drag-and-drop before running the conflict-aware transfer. */
export interface TransferPlanState {
  open: boolean;
  entries: DavResource[];
  destFolder: string;
  mode: TransferMode;
  canMove: boolean;
  canCopy: boolean;
  srcServerId: string | null;
  destServerId: string | null;
}

export const emptyTransferPlan: TransferPlanState = {
  open: false,
  entries: [],
  destFolder: '/',
  mode: 'move',
  canMove: true,
  canCopy: true,
  srcServerId: null,
  destServerId: null,
};

/** Read-only reactive source of the currently visible items (ref or computed). */
export type ItemsSource = { readonly value: DavResource[] };

export interface PasteDest {
  path: string;
  serverId: string | null;
}

export interface FileActionsDeps {
  dav: ReturnType<typeof useDavSession>;
  dialogs: ReturnType<typeof useDialogs>;
  toast: ReturnType<typeof useToast>;
  clipboard: ReturnType<typeof useClipboard>;
  selection: ReturnType<typeof useSelection>;
  listingItems: ItemsSource;
  relocate: Ref<RelocateState>;
  transferPlan: Ref<TransferPlanState>;
  /** Progress-aware download (DAV + archive). Returns false if user canceled. */
  downloadItems: (list: DavResource[]) => boolean | Promise<boolean>;
  /** Active server id for clipboard staging / cross-server paste. */
  activeServerId: () => string | null;
  /** Build a DavClient for any saved server (ephemeral if not active). */
  getClientFor: (serverId: string) => Promise<DavClient | null>;
  /** Paste dest — focused dual pane path + server. */
  getPasteDest?: () => PasteDest;
  /** Clear all pane selections after clipboard stage / transfer. */
  clearAllSelections?: () => void;
  /** After move/copy/paste — reload panes, etc. */
  onAfterTransfer?: () => void | Promise<void>;
}

/**
 * File operation handlers (copy/cut/paste/move/rename/mkdir/delete/download)
 * shared by keyboard shortcuts, context menus, and drag & drop.
 */
export function useFileActions(deps: FileActionsDeps) {
  const {
    dav,
    dialogs,
    toast,
    clipboard,
    selection,
    listingItems,
    relocate,
    transferPlan,
    downloadItems,
    activeServerId,
    getClientFor,
  } = deps;
  const pasteDest = (): PasteDest =>
    deps.getPasteDest?.() ?? {
      path: dav.path.value,
      serverId: deps.activeServerId(),
    };
  const afterTransfer = async () => {
    await deps.onAfterTransfer?.();
  };
  const clearSelections = () => {
    selection.clear();
    deps.clearAllSelections?.();
  };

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

  /** Paste — same-server COPY/MOVE, or cross-server stream copy (+ delete if cut). */
  async function onPaste() {
    const clip = clipboard.state.value;
    if (!clip || !clip.entries.length) return;
    const dest = pasteDest();
    const destId = dest.serverId ?? activeServerId();
    if (!destId || !dav.session.value) return;
    const srcId = clip.entries[0]!.serverId;
    const cross = !!srcId && srcId !== destId;
    const mode: TransferMode = clip.mode === 'cut' ? 'move' : 'copy';

    if (cross && clip.mode === 'cut') {
      const okMove = await dialogs.confirm(
        t(
          'Move %d items to this server? They will be copied here, then deleted on the source server.',
          clip.entries.length,
        ),
        { title: t('Move between servers'), okLabel: t('Move'), icon: 'move', danger: true },
      );
      if (!okMove) return;
    } else {
      const okPaste = await dialogs.confirm(
        t(
          'Paste %d items here as %s?',
          clip.entries.length,
          clip.mode === 'cut' ? t('Move') : t('Copy'),
        ),
        { title: t('Paste'), okLabel: t('Paste'), icon: 'paste-here' },
      );
      if (!okPaste) return;
    }

    let results;
    if (cross) {
      const srcClient = await getClientFor(srcId);
      const destClient =
        destId === activeServerId() && dav.session.value
          ? dav.session.value.client
          : await getClientFor(destId);
      if (!srcClient || !destClient) {
        toast.error(t('Source server is unavailable.'));
        return;
      }
      toast.show(
        clip.entries.length === 1
          ? t('Copying “%s” between servers…', clip.entries[0]!.name)
          : t('Copying %d items between servers…', clip.entries.length),
      );
      results = await runCrossServerTransferPlan(
        {
          srcClient,
          destClient,
          pickAction: dialogs.pickAction,
          deleteSource: clip.mode === 'cut',
        },
        clip.entries,
        dest.path,
        mode,
      );
    } else if (destId === activeServerId()) {
      results = await dav.transferWithConflicts(
        clip.entries,
        dest.path,
        mode,
        dialogs.pickAction,
      );
    } else {
      /* Same non-active server (e.g. clipboard + paste both on secondary). */
      const destClient = await getClientFor(destId);
      if (!destClient) {
        toast.error(t('Source server is unavailable.'));
        return;
      }
      results = await runTransferPlan(
        {
          client: destClient,
          pickAction: dialogs.pickAction,
          path: dest.path,
          busy: dav.busy,
          error: dav.error,
          refresh: async () => {},
        },
        clip.entries,
        dest.path,
        mode,
      );
    }

    const done = results.filter((r) => r.result === 'done');
    for (const failed of results.filter((r) => r.result === 'error')) {
      toast.error(`${failed.entry.name}: ${failed.error}`);
    }
    if (done.length) {
      toast.show(
        done.length === 1
          ? t('Pasted “%s”', done[0]!.entry.name)
          : t('Pasted %d items', done.length),
      );
      clipboard.clear();
    }
    await afterTransfer();
  }

  function requestMove(item: DavResource) {
    relocate.value = { open: true, mode: 'move', items: [item] };
  }

  function onSelMove() {
    const list = selection.selectedItems(listingItems.value);
    if (!list.length) return;
    relocate.value = { open: true, mode: 'move', items: list };
  }

  function relocateCancel() {
    relocate.value = { open: false, mode: 'move', items: [] };
  }

  async function relocateApply(payload: {
    destFolder: string;
    mode: 'move' | 'copy';
  }) {
    const list = relocate.value.items;
    const mode = payload.mode;
    const destFolder = payload.destFolder;
    if (!list.length) {
      relocateCancel();
      return;
    }
    const blocked = dropBlockedReason(list, destFolder, { mode });
    if (blocked) {
      toast.error(blocked);
      return;
    }
    relocateCancel();
    const results = await dav.transferWithConflicts(
      list,
      destFolder,
      mode,
      dialogs.pickAction,
    );
    const done = results.filter((r) => r.result === 'done');
    for (const failed of results.filter((r) => r.result === 'error')) {
      toast.error(`${failed.entry.name}: ${failed.error}`);
    }
    if (done.length) {
      toast.show(
        mode === 'move'
          ? done.length === 1
            ? t('Moved “%s”', done[0]!.entry.name)
            : t('Moved %d items', done.length)
          : done.length === 1
            ? t('Copied “%s”', done[0]!.entry.name)
            : t('Copied %d items', done.length),
      );
      selection.clear();
      await afterTransfer();
    } else if (dav.error.value) {
      toast.error(dav.error.value);
    }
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
    let value = await dialogs.prompt({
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
    const ok = await dav.deleteItems(list);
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
    const list = selection.selectedItems(listingItems.value).filter((i) => !i.isDir);
    if (!list.length) return;
    const started = await downloadItems(list);
    if (started) selection.clear();
  }

  /** Drag-and-drop entry point — opens the transfer sheet instead of a plain confirm. */
  function onDragDrop(
    list: DavResource[],
    destPath: string,
    mode: TransferMode,
    meta?: DragDropMeta,
  ) {
    if (!list.length) return;
    const srcServerId = meta?.srcServerId ?? activeServerId();
    const destServerId = meta?.destServerId ?? activeServerId();
    transferPlan.value = {
      open: true,
      entries: list,
      destFolder: destPath,
      mode,
      canMove: true,
      canCopy: true,
      srcServerId,
      destServerId,
    };
  }

  function transferPlanCancel() {
    transferPlan.value = { ...transferPlan.value, open: false };
  }

  async function transferPlanApply(payload: { mode: 'move' | 'copy'; entries: DavResource[] }) {
    const destFolder = transferPlan.value.destFolder;
    const srcServerId = transferPlan.value.srcServerId ?? activeServerId();
    const destServerId = transferPlan.value.destServerId ?? activeServerId();
    transferPlanCancel();
    if (!payload.entries.length) return;

    const cross = !!srcServerId && !!destServerId && srcServerId !== destServerId;
    let results;
    if (cross) {
      const srcClient = await getClientFor(srcServerId);
      const destClient =
        destServerId === activeServerId() && dav.session.value
          ? dav.session.value.client
          : await getClientFor(destServerId);
      if (!srcClient || !destClient) {
        toast.error(t('Source server is unavailable.'));
        return;
      }
      toast.show(
        payload.entries.length === 1
          ? t('Copying “%s” between servers…', payload.entries[0]!.name)
          : t('Copying %d items between servers…', payload.entries.length),
      );
      results = await runCrossServerTransferPlan(
        {
          srcClient,
          destClient,
          pickAction: dialogs.pickAction,
          deleteSource: payload.mode === 'move',
        },
        payload.entries,
        destFolder,
        payload.mode,
      );
    } else if (destServerId === activeServerId()) {
      results = await dav.transferWithConflicts(
        payload.entries,
        destFolder,
        payload.mode,
        dialogs.pickAction,
      );
    } else {
      const destClient = await getClientFor(destServerId!);
      if (!destClient) {
        toast.error(t('Source server is unavailable.'));
        return;
      }
      results = await runTransferPlan(
        {
          client: destClient,
          pickAction: dialogs.pickAction,
          path: destFolder,
          busy: dav.busy,
          error: dav.error,
          refresh: async () => {},
        },
        payload.entries,
        destFolder,
        payload.mode,
      );
    }

    const done = results.filter((r) => r.result === 'done');
    for (const failed of results.filter((r) => r.result === 'error')) {
      toast.error(`${failed.entry.name}: ${failed.error}`);
    }
    if (done.length) {
      toast.show(
        payload.mode === 'move'
          ? done.length === 1
            ? t('Moved “%s”', done[0]!.entry.name)
            : t('Moved %d items', done.length)
          : done.length === 1
            ? t('Copied “%s”', done[0]!.entry.name)
            : t('Copied %d items', done.length),
      );
    }
    clearSelections();
    await afterTransfer();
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
