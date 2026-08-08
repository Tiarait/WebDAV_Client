import { computed, ref, shallowRef, watch, type ComputedRef } from 'vue';
import { type DavClient } from '@webdav-client/core';
import { t } from '../../i18n/index.js';
import type { useArchiveBrowser } from '../useArchiveBrowser.js';
import type { useArchiveIntegration } from './useArchiveIntegration.js';
import type { useDavSession } from '../useDavSession.js';
import type { useDialogs } from '../useDialogs.js';
import type { useListingSort } from '../useListingSort.js';
import type { useSearch } from '../useSearch.js';
import type { useSelection } from '../useSelection.js';
import type { useServersRegistry } from '../useServersRegistry.js';
import type { useTagBrowse } from '../useTagBrowse.js';
import type { useToast } from '../useToast.js';
import type { useAppPrefs } from '../useAppPrefs.js';
import type { useServerConnect } from './useServerConnect.js';
import { usePaneListing as createPaneListing } from '../usePaneListing.js';
import { useSelection as createSelection } from '../useSelection.js';
import {
  readPathSync,
  readSecondaryServerId,
  writePathSync,
  writeSecondaryServerId,
} from './dualPaneStorage.js';
import { useTagBrowsePanes, type TagBrowsePanes } from './useTagBrowsePanes.js';
import { canFolderArchive } from '../../dav/folderArchiveState.js';
import { refreshFolderArchiveCapability } from '../../dav/folderArchiveSync.js';
import { refreshServerImageThumbsCapability } from '../../dav/serverThumbsState.js';
import { refreshServerSyncCapability } from '../../dav/serverSyncState.js';

export interface DualPaneDeps {
  dualPane: ComputedRef<boolean>;
  appPrefs: ReturnType<typeof useAppPrefs>;
  dav: ReturnType<typeof useDavSession>;
  archive: ReturnType<typeof useArchiveBrowser>;
  archiveIntegration: ReturnType<typeof useArchiveIntegration>;
  search: ReturnType<typeof useSearch>;
  listingSort: ReturnType<typeof useListingSort>;
  tagBrowse: ReturnType<typeof useTagBrowse>;
  servers: ReturnType<typeof useServersRegistry>;
  selection: ReturnType<typeof useSelection>;
  getClientFor: (serverId: string) => Promise<DavClient | null>;
  toast: ReturnType<typeof useToast>;
  dialogs: ReturnType<typeof useDialogs>;
  serverConnect: ReturnType<typeof useServerConnect>;
}

/**
 * Dual-pane state: secondary listing, path sync, and per-pane primary listings
 * that branch on tag-browse / search ownership.
 */
export function useDualPane(deps: DualPaneDeps) {
  const {
    dualPane,
    appPrefs,
    dav,
    archive,
    archiveIntegration,
    search,
    listingSort,
    tagBrowse,
    servers,
    selection,
    getClientFor,
    toast,
    dialogs,
    serverConnect,
  } = deps;

  /** Dual-pane focus: `a` = primary (dav session), `b` = secondary listing. */
  const focusedPane = ref<'a' | 'b'>('a');
  /** Which pane owns the active search overlay (results + search chrome). */
  const searchPane = ref<'a' | 'b'>('a');
  /** Keep both panes on the same server + path after each navigation / server switch. */
  const pathSync = ref(readPathSync());

  let pathSyncLockDepth = 0;
  function isPathSyncLocked() {
    return pathSyncLockDepth > 0;
  }
  async function withPathSyncLock(fn: () => Promise<void>) {
    pathSyncLockDepth += 1;
    try {
      await fn();
    } finally {
      pathSyncLockDepth = Math.max(0, pathSyncLockDepth - 1);
    }
  }

  const secondaryServerId = ref<string | null>(readSecondaryServerId());
  const secondaryClient = shallowRef<DavClient | null>(null);
  const secondary = createPaneListing(() => secondaryClient.value);
  const secondarySelection = createSelection();

  const tagBrowsePanes: TagBrowsePanes = useTagBrowsePanes({
    tagBrowse,
    dualPane,
    pathSync,
  });
  const {
    tagBrowseOnA,
    tagBrowseOnB,
    tagBrowseShowingA,
    tagBrowseMirrored,
    exitTagBrowseAll,
    dismissTagBrowseOn,
  } = tagBrowsePanes;

  const listingItems = computed(() => {
    if (tagBrowseShowingA.value) return listingSort.apply(tagBrowse.items.value);
    // B owns search — keep A's normal DAV/archive listing.
    if (search.active.value && searchPane.value === 'b') {
      if (archive.open.value) return listingSort.apply(archive.items.value);
      return listingSort.apply(dav.items.value);
    }
    return listingSort.apply(archiveIntegration.listingItems.value);
  });

  const { listingParentPath: archiveParentPath, currentPath: archiveCurrentPath } =
    archiveIntegration;

  const listingParentPath = computed(() => {
    if (tagBrowseShowingA.value) return null;
    if (search.active.value && searchPane.value === 'b') {
      return archive.open.value ? archiveParentPath.value : dav.parentPath.value;
    }
    return archiveParentPath.value;
  });

  /** Path pill: tag filter title while browsing by tag (not a real DAV path). */
  const currentPath = computed(() =>
    tagBrowseShowingA.value ? tagBrowse.title.value : archiveCurrentPath.value,
  );

  const selectionHasFiles = computed(() => {
    const zip = canFolderArchive(servers.activeId.value);
    return selection
      .selectedItems(listingItems.value)
      .some((i) => !i.isDir || (i.isDir && zip));
  });

  const secondaryListingItems = computed(() => {
    if (tagBrowseMirrored.value) {
      return listingSort.apply(tagBrowse.items.value);
    }
    if (search.active.value && searchPane.value === 'b') {
      return listingSort.apply(search.results.value);
    }
    return listingSort.apply(secondary.items.value);
  });

  const secondaryListingParentPath = computed(() => {
    if (tagBrowseMirrored.value) return null;
    if (search.active.value && searchPane.value === 'b') return null;
    return secondary.parentPath.value;
  });

  const secondaryCurrentPath = computed(() =>
    tagBrowseMirrored.value
      ? tagBrowse.title.value
      : secondary.path.value || '/',
  );

  const secondaryListingBusy = computed(() =>
    tagBrowseMirrored.value ? tagBrowse.loading.value : secondary.busy.value,
  );

  const secondarySelectionHasFiles = computed(() => {
    const zip = canFolderArchive(secondaryServerId.value);
    return secondarySelection
      .selectedItems(secondaryListingItems.value)
      .some((i) => !i.isDir || (i.isDir && zip));
  });

  watch(
    () =>
      [
        dualPane.value,
        secondaryServerId.value,
        servers.activeId.value,
        dav.session.value?.baseUrl ?? null,
      ] as const,
    async ([on, secId, activeId]) => {
      if (isPathSyncLocked()) return;
      await withPathSyncLock(async () => {
        if (!on) {
          focusedPane.value = 'a';
          secondaryClient.value = null;
          return;
        }
        let id = secId;
        let fellBackToActive = false;
        if (!id || !servers.servers.value.some((s) => s.id === id)) {
          id = activeId;
          fellBackToActive = true;
          if (id) {
            secondaryServerId.value = id;
            writeSecondaryServerId(id);
          }
        }
        if (!id) {
          secondaryClient.value = null;
          secondary.reset();
          return;
        }
        if (id === activeId && dav.session.value) {
          secondaryClient.value = dav.session.value.client;
        } else {
          secondaryClient.value = await getClientFor(id);
        }
        if (!secondaryClient.value) {
          secondary.reset();
          return;
        }
        void refreshFolderArchiveCapability({
          serverId: id,
          client: secondaryClient.value,
          kindPref: 'auto',
          persist: (adapter) => servers.patch(id, { folderArchive: adapter }),
        });
        void refreshServerImageThumbsCapability({ client: secondaryClient.value });
        void refreshServerSyncCapability({ client: secondaryClient.value });
        // Keep the right pane where it was. Only seed from the left when the
        // secondary server was just initialized (no saved id) — never follow
        // left-pane server/path switches unless path sync is on (separate watch).
        const start = fellBackToActive
          ? dav.path.value || '/'
          : secondary.path.value || '/';
        await secondary.openPath(start);
      });
    },
  );

  /** Point pane B at a server + path without stealing focus (used by path sync). */
  async function applySecondaryLocation(id: string, path: string) {
    secondaryServerId.value = id;
    writeSecondaryServerId(id);
    if (id === servers.activeId.value && dav.session.value) {
      secondaryClient.value = dav.session.value.client;
    } else {
      secondaryClient.value = await getClientFor(id);
    }
    if (!secondaryClient.value) {
      secondary.reset();
      toast.error(t('Source server is unavailable.'));
      return;
    }
    void refreshFolderArchiveCapability({
      serverId: id,
      client: secondaryClient.value,
      kindPref: 'auto',
      persist: (adapter) => servers.patch(id, { folderArchive: adapter }),
    });
    void refreshServerImageThumbsCapability({ client: secondaryClient.value });
    void refreshServerSyncCapability({ client: secondaryClient.value });
    await secondary.openPath(path);
  }

  async function setSecondaryServer(id: string, path = '/') {
    // Manual B location change leaves the tag filter on B.
    dismissTagBrowseOn('b');
    secondarySelection.clear();
    focusedPane.value = 'b';
    await withPathSyncLock(async () => {
      await applySecondaryLocation(id, path);
    });
    if (pathSync.value) await mirrorLocationFrom('b');
  }

  /**
   * Path sync = same location on both panes (server + path).
   * Mirrors the source pane onto the other without changing focus.
   */
  async function mirrorLocationFrom(source: 'a' | 'b') {
    if (!pathSync.value || !dualPane.value || isPathSyncLocked()) return;
    await withPathSyncLock(async () => {
      if (source === 'a') {
        if (archive.open.value || tagBrowseShowingA.value) return;
        const id = servers.activeId.value;
        if (!id || !dav.session.value) return;
        const next = dav.path.value || '/';
        if (
          secondaryServerId.value === id &&
          (secondary.path.value || '/') === next
        ) {
          return;
        }
        secondarySelection.clear();
        dismissTagBrowseOn('b');
        await applySecondaryLocation(id, next);
        if (secondary.error.value) toast.error(secondary.error.value);
        return;
      }

      if (tagBrowseMirrored.value) return;
      const id = secondaryServerId.value;
      if (!id) return;
      const next = secondary.path.value || '/';
      if (
        servers.activeId.value === id &&
        (dav.path.value || '/') === next
      ) {
        return;
      }
      exitTagBrowseAll();
      if (search.active.value) search.exit();
      archive.close();
      selection.clear();
      await serverConnect.onActivateServer(id, { path: next });
      if (dav.error.value) toast.error(dav.error.value);
    });
  }

  function setPathSync(on: boolean) {
    pathSync.value = on;
    writePathSync(on);
    if (on && dualPane.value) {
      if (tagBrowse.active.value && (tagBrowseOnA.value || tagBrowseOnB.value)) {
        tagBrowseOnA.value = true;
        tagBrowseOnB.value = true;
        secondarySelection.clear();
      } else {
        void mirrorLocationFrom(focusedPane.value);
      }
    }
  }

  function togglePathSync() {
    setPathSync(!pathSync.value);
  }

  watch(
    () => [dav.path.value, servers.activeId.value] as const,
    async ([nextPath, nextId], prev) => {
      if (!pathSync.value || !dualPane.value || isPathSyncLocked()) return;
      if (archive.open.value || tagBrowseShowingA.value) return;
      const [prevPath, prevId] = prev ?? [undefined, undefined];
      if (nextPath === prevPath && nextId === prevId) return;
      await mirrorLocationFrom('a');
    },
  );

  watch(
    () => [secondary.path.value, secondaryServerId.value] as const,
    async ([nextPath, nextId], prev) => {
      if (!pathSync.value || !dualPane.value || isPathSyncLocked()) return;
      const [prevPath, prevId] = prev ?? [undefined, undefined];
      if (nextPath === prevPath && nextId === prevId) return;
      await mirrorLocationFrom('b');
    },
  );

  function focusPane(id: 'a' | 'b') {
    focusedPane.value = id;
  }

  function setDualPane(on: boolean) {
    appPrefs.setDualPane(on);
    if (!on) focusedPane.value = 'a';
    else if (!secondaryServerId.value && servers.activeId.value) {
      secondaryServerId.value = servers.activeId.value;
      writeSecondaryServerId(servers.activeId.value);
    }
  }

  function secondaryTransferCtx() {
    const client = secondaryClient.value;
    if (!client) return null;
    return {
      client,
      ask: dialogs.confirm,
      path: secondary.path.value,
      busy: secondary.busy,
      error: secondary.error,
      refresh: async (_c: DavClient, p: string) => {
        await secondary.openPath(p);
      },
    };
  }

  /** Left pane location → right (same server + path). */
  async function equalizePathToRight() {
    if (!dualPane.value) return;
    const id = servers.activeId.value;
    if (!id || !dav.session.value) {
      toast.error(t('Source server is unavailable.'));
      return;
    }
    if (search.active.value && searchPane.value === 'b') search.exit();
    // Tag filter on left: push the same filter onto B (like sync, but one-shot).
    if (tagBrowseShowingA.value) {
      tagBrowseOnB.value = true;
      secondarySelection.clear();
      focusedPane.value = 'b';
      await withPathSyncLock(async () => {
        await applySecondaryLocation(id, dav.path.value || '/');
      });
      return;
    }
    dismissTagBrowseOn('b');
    const next = dav.path.value || '/';
    await setSecondaryServer(id, next);
    if (secondary.error.value) toast.error(secondary.error.value);
  }

  /** Right pane location → left (same server + path). */
  async function equalizePathToLeft() {
    if (!dualPane.value) return;
    // Push B's tag filter onto A (or already matching).
    if (tagBrowseMirrored.value) {
      tagBrowseOnA.value = true;
      selection.clear();
      focusedPane.value = 'a';
      return;
    }
    const id = secondaryServerId.value;
    if (!id) {
      toast.error(t('Source server is unavailable.'));
      return;
    }
    const next = secondary.path.value || '/';
    focusedPane.value = 'a';
    exitTagBrowseAll();
    if (search.active.value) search.exit();
    archive.close();
    await withPathSyncLock(async () => {
      await serverConnect.onActivateServer(id, { path: next });
      if (dav.error.value) toast.error(dav.error.value);
    });
    if (pathSync.value) await mirrorLocationFrom('a');
  }

  return {
    focusedPane,
    searchPane,
    pathSync,
    isPathSyncLocked,
    withPathSyncLock,
    secondaryServerId,
    secondaryClient,
    secondary,
    secondarySelection,
    tagBrowsePanes,
    tagBrowseOnA,
    tagBrowseOnB,
    tagBrowseShowingA,
    tagBrowseMirrored,
    exitTagBrowseAll,
    dismissTagBrowseOn,
    listingItems,
    listingParentPath,
    currentPath,
    selectionHasFiles,
    secondaryListingItems,
    secondaryListingParentPath,
    secondaryCurrentPath,
    secondaryListingBusy,
    secondarySelectionHasFiles,
    applySecondaryLocation,
    setSecondaryServer,
    mirrorLocationFrom,
    equalizePathToRight,
    equalizePathToLeft,
    setPathSync,
    togglePathSync,
    focusPane,
    setDualPane,
    secondaryTransferCtx,
  };
}

export type DualPane = ReturnType<typeof useDualPane>;
