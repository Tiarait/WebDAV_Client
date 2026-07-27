import { ref, type ComputedRef, type Ref } from 'vue';
import type { DavResource } from '@webdav-client/core';
import type { Platform } from '@webdav-client/platform-api';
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
import type { useUploadQueue, UploadRow } from '../useUploadQueue.js';
import type { useFileActions, RelocateState } from './useFileActions.js';
import type { useServerConnect } from './useServerConnect.js';
import type { DualPane } from './useDualPane.js';
import type { PaneSelection } from './usePaneSelection.js';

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
    uploads,
    fileActions,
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
    secondaryClient,
    secondary,
    secondarySelection,
    applySecondaryLocation,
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

  /** No servers yet — toast + nudge CONNECT DIALOG A (empty-state). */
  function onNeedServer() {
    toast.warning(t('Add a server first'));
    // Mobile drawer: close so the empty-state card is visible behind it.
    sidebar.closeMobile();

    const card = document.querySelector<HTMLElement>(
      '.connect-slot [data-connect-surface="empty-state"]',
    );
    if (!card) return;

    card.classList.remove('connect-nudge', 'connect-enter');
    card.classList.add('connect-ready');
    // Restart nudge animation.
    void card.offsetWidth;
    card.classList.remove('connect-ready');
    card.classList.add('connect-nudge');

    card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const url = document.getElementById('wd-connect-url') as HTMLInputElement | null;
    url?.focus();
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

  function uploadCtx() {
    if (!dav.session.value) return null;
    const onSecondary =
      dualPane.value &&
      focusedPane.value === 'b' &&
      secondaryClient.value &&
      secondaryServerId.value;
    return {
      client: onSecondary ? secondaryClient.value! : dav.session.value.client,
      destFolder: onSecondary ? secondary.path.value : dav.path.value,
      dialogs: { pickAction: dialogs.pickAction },
      onSuccess: () => {
        void dav.reload();
        if (dualPane.value) void secondary.reload();
      },
      nativeUpload: platform.shell.uploadFile,
      nativePathUpload: platform.shell.uploadFromPath,
    };
  }

  function onUpload(files: FileList | File[]) {
    const ctx = uploadCtx();
    if (!ctx) return;
    uploads.open();
    return uploads.enqueue(files, ctx);
  }

  function onUploadPickFiles() {
    const ctx = uploadCtx();
    if (ctx) uploads.pickFiles(ctx);
  }

  function onUploadPickFolder() {
    const ctx = uploadCtx();
    if (ctx) uploads.pickFolder(ctx);
  }

  function onUploadShowError(row: UploadRow) {
    if (row.error) toast.error(row.error);
  }

  function onOpenSearch() {
    dismissTagBrowseOn(focusedPane.value);
    if (dualPane.value && focusedPane.value === 'b') {
      const client = secondaryClient.value;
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

  /** Open a tag-browse hit; switch server when the item lives on another mount. */
  async function openTagBrowseItem(item: DavResource, pane: 'a' | 'b' = 'a') {
    const meta = tagBrowse.metaFor(item);
    const serverId =
      meta?.serverId ??
      (pane === 'b' ? secondaryServerId.value : servers.activeId.value);
    if (pathSync.value) {
      exitTagBrowseAll();
    } else {
      dismissTagBrowseOn(pane);
    }
    if (!serverId) return;

    if (pane === 'b' && !pathSync.value) {
      const targetPath = item.isDir ? item.path : pathParentOf(item.path);
      await withPathSyncLock(async () => {
        await applySecondaryLocation(serverId, targetPath);
      });
      if (!item.isDir) {
        const found =
          secondary.items.value.find((i) => i.path === item.path) ?? item;
        archiveIntegration.onItemActivate(found);
      }
      return;
    }

    if (serverId !== servers.activeId.value || !dav.session.value) {
      const targetPath = item.isDir ? item.path : pathParentOf(item.path);
      await serverConnect.onActivateServer(serverId, { path: targetPath });
      if (!dav.session.value) return;
      if (!item.isDir) {
        const found =
          dav.items.value.find((i) => i.path === item.path) ?? item;
        archiveIntegration.onItemActivate(found);
      }
      if (pathSync.value) await mirrorLocationFrom('a');
      return;
    }
    if (item.isDir) await archiveIntegration.navigate(item.path);
    else archiveIntegration.onItemActivate(item);
    if (pathSync.value) await mirrorLocationFrom('a');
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
    else archiveIntegration.onItemActivate(item);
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
    } else archiveIntegration.onItemActivate(item);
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
    } else archiveIntegration.onItemActivate(item);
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

  async function onSecondarySelDelete() {
    const list = secondarySelection.selectedItems(secondary.items.value);
    if (!list.length) return;
    const same =
      secondaryServerId.value === servers.activeId.value || !secondaryServerId.value;
    let ok = false;
    if (same) {
      ok = await dav.deleteItems(list);
    } else {
      const ctx = secondaryTransferCtx();
      if (!ctx) return;
      ok = await transferOps.deleteItems(ctx, list);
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
  }

  async function onSecondarySelDownload() {
    const list = secondarySelection
      .selectedItems(secondary.items.value)
      .filter((i) => !i.isDir);
    if (!list.length) return;
    const started = await archiveIntegration.downloadItemsAny(list);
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
    openPin,
    onRefresh,
  };
}

export type PaneNavigation = ReturnType<typeof usePaneNavigation>;
