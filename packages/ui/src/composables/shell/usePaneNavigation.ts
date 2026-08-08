import { ref, type ComputedRef, type Ref } from 'vue';
import type { DavResource } from '@webdav-client/core';
import { canAddExtraServers, type Platform } from '@webdav-client/platform-api';
import type { TreeNode } from '../../tree/types.js';
import { t } from '../../i18n/index.js';
import * as transferOps from '../../dav/transferOps.js';
import type { TagColor } from '../useItemTags.js';
import type { useAppPrefs } from '../useAppPrefs.js';
import type { useArchiveBrowser } from '../useArchiveBrowser.js';
import type { useArchiveIntegration } from './useArchiveIntegration.js';
import type { useDavSession } from '../useDavSession.js';
import type { useDialogs } from '../useDialogs.js';
import type { useFolderTree } from '../useFolderTree.js';
import type { useSearch } from '../useSearch.js';
import type { useSelection } from '../useSelection.js';
import type { useServersRegistry } from '../useServersRegistry.js';
import type { useSidebar } from '../useSidebar.js';
import type { useTagBrowse } from '../useTagBrowse.js';
import type { useToast } from '../useToast.js';
import type { useUploadQueue } from '../useUploadQueue.js';
import type { useFileActions, RelocateState } from './useFileActions.js';
import type { useServerConnect } from './useServerConnect.js';
import type { DualPane } from './useDualPane.js';
import type { PaneSelection } from './usePaneSelection.js';
import { createOpenTagBrowseItem } from './openTagBrowseItem.js';
import { createPaneUploadHandlers } from './paneUploadHandlers.js';
import { enqueueDeleteBatch } from './fileActionsDelete.js';
import { invalidateListingCache } from '../../dav/listingCache.js';
import { ensureDirSlash } from '../../tree/types.js';

export interface PaneNavigationDeps {
  platform: Platform;
  appPrefs: ReturnType<typeof useAppPrefs>;
  dav: ReturnType<typeof useDavSession>;
  archive: ReturnType<typeof useArchiveBrowser>;
  archiveIntegration: ReturnType<typeof useArchiveIntegration>;
  search: ReturnType<typeof useSearch>;
  selection: ReturnType<typeof useSelection>;
  servers: ReturnType<typeof useServersRegistry>;
  tree: ReturnType<typeof useFolderTree>;
  sidebar: ReturnType<typeof useSidebar>;
  dialogs: ReturnType<typeof useDialogs>;
  toast: ReturnType<typeof useToast>;
  uploads: ReturnType<typeof useUploadQueue>;
  fileActions: ReturnType<typeof useFileActions>;
  /** Shared TransferDock queue (copy/move/delete). */
  crossServerQueue: ReturnType<typeof import('../useCrossServerQueue.js').useCrossServerQueue>;
  serverConnect: ReturnType<typeof useServerConnect>;
  tagBrowse: ReturnType<typeof useTagBrowse>;
  dualPane: ComputedRef<boolean>;
  dual: DualPane;
  paneSelection: PaneSelection;
  listingItems: ComputedRef<DavResource[]>;
  secondaryListingItems: ComputedRef<DavResource[]>;
  tagBrowseShowingA: ComputedRef<boolean>;
  tagBrowseMirrored: ComputedRef<boolean>;
  tagBrowseOnA: Ref<boolean>;
  tagBrowseOnB: Ref<boolean>;
  exitTagBrowseAll: () => void;
  dismissTagBrowseOn: (pane: 'a' | 'b') => void;
  relocate: Ref<RelocateState>;
  overlay: Ref<'none' | 'settings'>;
  showingTree: Ref<boolean>;
}

/** Listing navigation, uploads, tree, search entry, and secondary-pane file ops. */
export function usePaneNavigation(deps: PaneNavigationDeps) {
  const {
    platform,
    appPrefs,
    dav,
    archive,
    archiveIntegration,
    search,
    selection,
    servers,
    tree,
    sidebar,
    dialogs,
    toast,
    fileActions,
    crossServerQueue,
    serverConnect,
    tagBrowse,
    dualPane,
    dual,
    paneSelection,
    listingItems,
    secondaryListingItems,
    tagBrowseShowingA,
    tagBrowseMirrored,
    tagBrowseOnA,
    tagBrowseOnB,
    exitTagBrowseAll,
    dismissTagBrowseOn,
    relocate,
    overlay,
    showingTree,
  } = deps;

  const {
    focusedPane,
    searchPane,
    pathSync,
    withPathSyncLock,
    secondaryServerId,
    secondary,
    secondarySelection,
    mirrorLocationFrom,
    focusPane,
    secondaryTransferCtx,
  } = dual;

  const { claimPaneSelection } = paneSelection;

  const treeRefreshing = ref(false);

  function pathParentOf(path: string): string {
    const clean = path.replace(/\/+$/, '');
    const i = clean.lastIndexOf('/');
    return i <= 0 ? '/' : clean.slice(0, i + 1);
  }

  const {
    uploadCtx,
    onUpload,
    onUploadPickFiles,
    onUploadPickFolder,
    onUploadShowError,
  } = createPaneUploadHandlers({
    platform: deps.platform,
    dav,
    dialogs,
    toast,
    uploads: deps.uploads,
    dualPane,
    activeServerId: () => servers.activeId.value,
    dual,
  });

  const openTagBrowseItem = createOpenTagBrowseItem({
    dav,
    servers,
    tagBrowse,
    archiveIntegration,
    serverConnect,
    dual,
    exitTagBrowseAll,
    dismissTagBrowseOn,
    pathParentOf,
  });

  /** No servers yet — toast + open Add server (or nudge welcome CTA). */
  function onNeedServer() {
    toast.warning(t('Add a server first'));
    sidebar.closeMobile();

    if (!canAddExtraServers(platform.config)) {
      const card = document.querySelector<HTMLElement>(
        '.connect-slot [data-connect-surface="empty-state"]',
      );
      card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }

    if (!servers.servers.value.length) {
      serverConnect.onAddServer();
      return;
    }

    const card = document.querySelector<HTMLElement>(
      '.connect-slot [data-connect-surface="empty-state"]',
    );
    if (!card) {
      serverConnect.onAddServer();
      return;
    }

    card.classList.remove('connect-nudge', 'connect-enter');
    card.classList.add('connect-ready');
    void card.offsetWidth;
    card.classList.remove('connect-ready');
    card.classList.add('connect-nudge');

    card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    card
      .querySelector<HTMLButtonElement>('.welcome-hub-primary')
      ?.focus();
  }

  async function onOpenTree() {
    if (!dav.session.value) return;
    exitTagBrowseAll();
    showingTree.value = true;
    if (window.matchMedia('(min-width: 801px)').matches && !sidebar.expanded.value) {
      sidebar.toggleHamburger();
    }
    await tree.openAt(dav.session.value.client, dav.path.value);
  }

  async function onTreeToggle(node: TreeNode) {
    if (!dav.session.value) return;
    await tree.toggleExpand(dav.session.value.client, node.path);
  }

  async function onRefreshTree() {
    if (!dav.session.value || treeRefreshing.value) return;
    treeRefreshing.value = true;
    try {
      await tree.refresh(dav.session.value.client);
    } finally {
      treeRefreshing.value = false;
    }
  }

  function onOpenSearch() {
    dismissTagBrowseOn(focusedPane.value);
    if (dualPane.value && focusedPane.value === 'b') {
      const client = dual.secondaryClient.value;
      if (!client) {
        toast.error(t('Source server is unavailable.'));
        return;
      }
      searchPane.value = 'b';
      secondarySelection.clear();
      search.configure({
        client,
        path: secondary.path.value,
        items: secondary.items.value,
      });
      search.enter();
      return;
    }
    searchPane.value = 'a';
    selection.clear();
    if (!dav.session.value) return;
    search.configure({
      client: dav.session.value.client,
      path: dav.path.value,
      items: dav.items.value,
    });
    search.enter();
  }

  async function openTagFilter(color: TagColor) {
    search.exit();
    archive.close();
    overlay.value = 'none';
    showingTree.value = false;
    focusedPane.value = 'a';
    selection.clear();
    tagBrowseOnA.value = true;
    // Sidebar targets left; mirror to B only while path sync is on.
    tagBrowseOnB.value = pathSync.value;
    if (pathSync.value) secondarySelection.clear();
    await tagBrowse.open(color);
  }

  function onHome() {
    if (dualPane.value && focusedPane.value === 'b') {
      dismissTagBrowseOn('b');
      search.exit();
      archive.close();
      void secondary.openPath('/');
      return;
    }
    dismissTagBrowseOn('a');
    search.exit();
    archive.close();
    void dav.goHome();
  }

  async function navigate(next: string) {
    if (dualPane.value && focusedPane.value === 'b' && !archive.open.value) {
      dismissTagBrowseOn('b');
      await secondary.openPath(next);
      return;
    }
    dismissTagBrowseOn('a');
    await archiveIntegration.navigate(next);
  }

  /** Listing clicks must exit tag browse before opening a folder (archiveIntegration.navigate alone does not). */
  function onItemClick(e: MouseEvent, item: DavResource) {
    focusPane('a');
    claimPaneSelection('a');
    if (!tagBrowseShowingA.value) {
      archiveIntegration.onItemClick(e, item, listingItems.value);
      return;
    }
    if (
      appPrefs.prefs.value.doubleClickToOpen &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.shiftKey
    ) {
      if (selection.count.value > 1) {
        selection.onItemClick(e, item, listingItems.value);
        return;
      }
      if (!(selection.count.value === 1 && selection.isSelected(item))) {
        selection.selectMany([item], 'replace');
      }
      return;
    }
    const mode = selection.onItemClick(e, item, listingItems.value);
    if (mode === 'open') void openTagBrowseItem(item, 'a');
  }

  function onItemActivate(item: DavResource) {
    if (tagBrowseShowingA.value) {
      void openTagBrowseItem(item, 'a');
      return;
    }
    if (item.isDir) void navigate(item.path);
    else archiveIntegration.onItemActivate(item, servers.activeId.value);
  }

  function onSecondaryItemClick(e: MouseEvent, item: DavResource) {
    focusPane('b');
    claimPaneSelection('b');
    const list = secondaryListingItems.value;
    if (tagBrowseMirrored.value) {
      if (
        appPrefs.prefs.value.doubleClickToOpen &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.shiftKey
      ) {
        if (secondarySelection.count.value > 1) {
          secondarySelection.onItemClick(e, item, list);
          return;
        }
        if (
          !(
            secondarySelection.count.value === 1 &&
            secondarySelection.isSelected(item)
          )
        ) {
          secondarySelection.selectMany([item], 'replace');
        }
        return;
      }
      const mode = secondarySelection.onItemClick(e, item, list);
      if (mode === 'open') void openTagBrowseItem(item, 'b');
      return;
    }
    if (
      appPrefs.prefs.value.doubleClickToOpen &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.shiftKey
    ) {
      if (secondarySelection.count.value > 1) {
        secondarySelection.onItemClick(e, item, list);
        return;
      }
      if (
        !(
          secondarySelection.count.value === 1 &&
          secondarySelection.isSelected(item)
        )
      ) {
        secondarySelection.selectMany([item], 'replace');
      }
      return;
    }
    const mode = secondarySelection.onItemClick(e, item, list);
    if (mode !== 'open') return;
    if (item.isDir) {
      if (search.active.value && searchPane.value === 'b') search.exit();
      dismissTagBrowseOn('b');
      void secondary.openPath(item.path);
    } else if (appPrefs.prefs.value.fileOpenAction === 'menu') {
      /* Listing opens the row menu */
    } else archiveIntegration.onItemActivate(item, secondaryServerId.value);
  }

  function onSecondaryItemActivate(item: DavResource) {
    focusPane('b');
    if (tagBrowseMirrored.value) {
      void openTagBrowseItem(item, 'b');
      return;
    }
    if (item.isDir) {
      if (search.active.value && searchPane.value === 'b') search.exit();
      dismissTagBrowseOn('b');
      void secondary.openPath(item.path);
    } else archiveIntegration.onItemActivate(item, secondaryServerId.value);
  }

  async function requestMkdir() {
    if (dualPane.value && focusedPane.value === 'b') {
      const value = await dialogs.prompt({
        title: t('New folder'),
        defaultValue: '',
        okLabel: t('Create'),
        icon: 'mkdir',
      });
      if (value) await secondary.mkdir(value);
      return;
    }
    await fileActions.requestMkdir();
  }

  async function requestMkfile() {
    if (dualPane.value && focusedPane.value === 'b') {
      const value = await dialogs.prompt({
        title: t('New file'),
        defaultValue: '',
        okLabel: t('Create'),
        icon: 'mkfile',
      });
      if (value) {
        await secondary.mkfile(value);
        if (secondary.error.value) toast.error(secondary.error.value);
      }
      return;
    }
    await fileActions.requestMkfile();
  }

  async function onSecondarySelDelete(): Promise<boolean> {
    const list = secondarySelection.selectedItems(secondary.items.value);
    if (!list.length) return false;
    const same =
      secondaryServerId.value === servers.activeId.value || !secondaryServerId.value;
    const ctx = same ? null : secondaryTransferCtx();
    const client = same
      ? dav.session.value?.client ?? null
      : ctx?.client ?? null;
    if (!client) return false;

    const queued = await enqueueDeleteBatch(
      {
        queue: crossServerQueue,
        confirm: dialogs.confirm,
        pickAction: dialogs.pickAction,
      },
      {
        client,
        items: list,
        onDone: async () => {
          invalidateListingCache();
          secondarySelection.clear();
          await secondary.reload();
          if (same) await dav.reload();
        },
      },
    );
    if (queued === 'queued') return true;
    if (queued === 'canceled') return false;

    let ok = false;
    if (same) {
      ok = await dav.deleteItems(list, { alreadyConfirmed: true });
    } else if (ctx) {
      ok = await transferOps.deleteItems(ctx, list, { alreadyConfirmed: true });
    }
    if (ok) {
      toast.show(
        list.length === 1
          ? t('Deleted “%s”', list[0]!.name)
          : t('Deleted %d items', list.length),
      );
      secondarySelection.clear();
      await secondary.reload();
      if (same) await dav.reload();
    } else {
      const err = same ? dav.error.value : secondary.error.value;
      if (err) toast.error(err);
    }
    return ok;
  }

  async function onSecondarySelDownload() {
    const list = secondarySelection.selectedItems(secondary.items.value);
    if (!list.length) return;
    const started = await archiveIntegration.downloadItemsAny(list, {
      serverId: secondaryServerId.value,
    });
    if (started) secondarySelection.clear();
  }

  function onSecondarySelMove() {
    const list = secondarySelection.selectedItems(secondaryListingItems.value);
    if (!list.length) return;
    relocate.value = { open: true, mode: 'move', items: list };
  }

  /** Sidebar / pins always target the left pane; mirror right only when path sync is on. */
  async function activateServerOnLeft(
    id: string,
    opts: { path?: string } = {},
  ) {
    // Sync off: leave B's tag filter alone (same as navigating on A).
    dismissTagBrowseOn('a');
    search.exit();
    archive.close();
    focusedPane.value = 'a';
    await withPathSyncLock(async () => {
      await serverConnect.onActivateServer(id, opts);
    });
    if (pathSync.value) await mirrorLocationFrom('a');
  }

  /** Open the destination folder of a successful upload / copy-move transfer. */
  async function openTransferDest(opts: {
    destFolder: string;
    destServerId?: string | null;
  }) {
    const folder = ensureDirSlash(opts.destFolder || '/');
    const sid = opts.destServerId ?? servers.activeId.value;

    if (dualPane.value && sid && sid === secondaryServerId.value) {
      dismissTagBrowseOn('b');
      focusedPane.value = 'b';
      if (secondary.path.value !== folder) await secondary.openPath(folder);
      return;
    }

    if (sid && sid !== servers.activeId.value) {
      await activateServerOnLeft(sid, { path: folder });
      return;
    }

    dismissTagBrowseOn('a');
    search.exit();
    archive.close();
    focusedPane.value = 'a';
    if (dav.path.value !== folder) await dav.openPath(folder);
  }

  async function openPin(pin: { serverId: string; path: string }) {
    await activateServerOnLeft(pin.serverId, { path: pin.path });
  }

  async function onRefresh() {
    if (tagBrowse.active.value) {
      await tagBrowse.refresh();
      return;
    }
    if (dualPane.value && focusedPane.value === 'b') {
      await secondary.reload();
      return;
    }
    await dav.reload();
  }

  return {
    treeRefreshing,
    pathParentOf,
    onNeedServer,
    onOpenTree,
    onTreeToggle,
    onRefreshTree,
    uploadCtx,
    onUpload,
    onUploadPickFiles,
    onUploadPickFolder,
    onUploadShowError,
    onOpenSearch,
    openTagFilter,
    onHome,
    navigate,
    openTagBrowseItem,
    onItemClick,
    onItemActivate,
    onSecondaryItemClick,
    onSecondaryItemActivate,
    requestMkdir,
    requestMkfile,
    onSecondarySelDelete,
    onSecondarySelDownload,
    onSecondarySelMove,
    activateServerOnLeft,
    openTransferDest,
    openPin,
    onRefresh,
  };
}

export type PaneNavigation = ReturnType<typeof usePaneNavigation>;
