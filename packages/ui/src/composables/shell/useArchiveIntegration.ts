import { computed, type Ref } from 'vue';
import type { DavResource } from '@webdav-client/core';
import type { Platform } from '@webdav-client/platform-api';
import { isBrowsableArchive } from '../../archive/formatDetect.js';
import { t } from '../../i18n/index.js';
import { blobFromResponse } from '../../dav/downloadQueue.js';
import type { AppPrefs } from '../useAppPrefs.js';
import { isArchiveVirtualPath, useArchiveBrowser } from '../useArchiveBrowser.js';
import type { useDavSession } from '../useDavSession.js';
import type { useDialogs } from '../useDialogs.js';
import type { useDownloadQueue } from '../useDownloadQueue.js';
import type { useFolderTree } from '../useFolderTree.js';
import type { usePreview } from '../usePreview.js';
import type { useSearch } from '../useSearch.js';
import type { useSelection } from '../useSelection.js';
import type { useToast } from '../useToast.js';
import { confirmBulkDownload } from '../../dav/downloadConfirm.js';

export interface ArchiveIntegrationDeps {
  platform: Platform;
  dav: ReturnType<typeof useDavSession>;
  archive: ReturnType<typeof useArchiveBrowser>;
  search: ReturnType<typeof useSearch>;
  selection: ReturnType<typeof useSelection>;
  preview: ReturnType<typeof usePreview>;
  toast: ReturnType<typeof useToast>;
  tree: ReturnType<typeof useFolderTree>;
  prefs: Ref<AppPrefs>;
  downloads: ReturnType<typeof useDownloadQueue>;
  dialogs: ReturnType<typeof useDialogs>;
}

/**
 * Overlays read-only ZIP browsing onto the normal DAV listing/navigation —
 * item click / open / download / preview all need to branch on "are we
 * inside an archive right now", so that logic lives together here instead
 * of scattered through useBrowserApp.
 */
export function useArchiveIntegration(deps: ArchiveIntegrationDeps) {
  const {
    platform,
    dav,
    archive,
    search,
    selection,
    preview,
    toast,
    tree,
    prefs,
    downloads,
    dialogs,
  } = deps;

  const listingItems = computed(() => {
    if (archive.open.value) return archive.items.value;
    return search.active.value ? search.results.value : dav.items.value;
  });

  const listingParentPath = computed(() => {
    if (archive.open.value) return archive.parentVirtualPath.value ?? dav.path.value;
    return search.active.value ? null : dav.parentPath.value;
  });

  const currentPath = computed(() =>
    archive.open.value ? archive.displayPath.value : dav.path.value,
  );

  const previewBlobLoader = computed(() => {
    if (!archive.open.value) return null;
    return async (item: DavResource): Promise<Blob> => {
      const inner = archive.innerFromVirtualPath(item.path);
      const blob = inner != null ? archive.extractBlob(inner) : null;
      if (!blob) throw new Error(archive.error.value || t('Failed to read archive.'));
      return blob;
    };
  });

  async function requestOpenArchive(item: DavResource) {
    if (!dav.session.value) return;
    await archive.openFromDav(dav.session.value.client, item);
    if (archive.error.value) toast.error(archive.error.value);
  }

  function closeArchive() {
    archive.close();
  }

  function downloadItemAny(item: DavResource) {
    if (item.isDir) return;
    if (isArchiveVirtualPath(item.path)) {
      downloads.enqueue({
        name: item.name,
        async load(onProgress) {
          const inner = archive.innerFromVirtualPath(item.path);
          const blob = inner != null ? archive.extractBlob(inner) : null;
          if (!blob) throw new Error(archive.error.value || t('Failed to read archive.'));
          onProgress(99);
          return blob;
        },
      });
      return;
    }
    if (!dav.session.value) return;
    const client = dav.session.value.client;
    if (platform.shell.downloadUrlToFile) {
      const remote = client.prepareGet(item.path);
      downloads.enqueue({
        name: item.name,
        remote,
      });
      return;
    }
    downloads.enqueue({
      name: item.name,
      async load(onProgress, signal) {
        const res = await client.get(item.path, signal);
        return blobFromResponse(res, onProgress, signal);
      },
    });
  }

  /** Multi-file download with a count/size confirm; single file starts immediately unless `force`. */
  async function downloadItemsAny(
    list: DavResource[],
    opts?: { title?: string; force?: boolean },
  ): Promise<boolean> {
    const files = await confirmBulkDownload(list, dialogs.confirm, opts);
    if (!files?.length) return false;
    for (const item of files) downloadItemAny(item);
    return true;
  }

  async function openLocalFile(item: DavResource, blob: Blob) {
    try {
      await platform.shell.openLocalFile(item.name, blob);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  }

  /** Pref “Open in browser” / preview Open — web: tab; desktop: temp + system app. */
  async function openInBrowser(item: DavResource) {
    if (item.isDir) return;
    try {
      if (isArchiveVirtualPath(item.path)) {
        const inner = archive.innerFromVirtualPath(item.path);
        const blob = inner != null ? archive.extractBlob(inner) : null;
        if (!blob) throw new Error(archive.error.value || t('Failed to read archive.'));
        await openLocalFile(item, blob);
        return;
      }
      if (!dav.session.value) return;
      const res = await dav.session.value.client.get(item.path);
      await openLocalFile(item, await res.blob());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  }

  async function openPreviewLocal(payload: { item: DavResource; blob: Blob }) {
    await openLocalFile(payload.item, payload.blob);
  }

  /** Apply user pref for opening a file (dirs / archives handled by callers). */
  function openFile(item: DavResource) {
    if (item.isDir) return;
    if (isArchiveVirtualPath(item.path)) {
      preview.show(item);
      return;
    }
    if (isBrowsableArchive(item.name)) {
      void requestOpenArchive(item);
      return;
    }
    const action = prefs.value.fileOpenAction;
    if (action === 'menu') {
      /* Listing opens the item menu on click; activate falls through to preview. */
      preview.show(item);
      return;
    }
    if (action === 'download') {
      downloadItemAny(item);
      return;
    }
    if (action === 'browser') {
      void openInBrowser(item);
      return;
    }
    preview.show(item);
  }

  function requestOpen(item: DavResource) {
    if (item.isDir) return;
    openFile(item);
  }

  async function navigate(next: string) {
    if (archive.open.value) {
      if (isArchiveVirtualPath(next)) {
        archive.openPath(next);
        return;
      }
      archive.close();
      if (next !== dav.path.value) await dav.openPath(next);
      tree.setActive(next);
      return;
    }
    if (search.active.value) search.exit();
    await dav.openPath(next);
    tree.setActive(next);
  }

  function onItemClick(
    e: MouseEvent,
    item: DavResource,
    /** Visible (sorted) listing — shift-range must match what the user sees. */
    visibleItems?: DavResource[],
  ) {
    const items = visibleItems ?? listingItems.value;
    if (archive.open.value) {
      if (item.isDir) void navigate(item.path);
      else if (prefs.value.doubleClickToOpen) {
        if (e.shiftKey || e.metaKey || e.ctrlKey) {
          selection.onItemClick(e, item, items);
          return;
        }
        // Already multi-selecting: toggle like normal selection mode.
        if (selection.count.value > 1) {
          selection.onItemClick(e, item, items);
          return;
        }
        if (!(selection.count.value === 1 && selection.isSelected(item))) {
          selection.selectMany([item], 'replace');
        }
      } else if (prefs.value.fileOpenAction === 'menu') {
        /* Listing opens the row menu at the click point. */
      } else {
        openFile(item);
      }
      return;
    }

    // Finder-like: plain click highlights one item (no toggle-off).
    // Once multi-select is active (2+), plain click toggles like when
    // double-click mode is off.
    if (
      prefs.value.doubleClickToOpen &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.shiftKey
    ) {
      if (selection.count.value > 1) {
        selection.onItemClick(e, item, items);
        return;
      }
      if (!(selection.count.value === 1 && selection.isSelected(item))) {
        selection.selectMany([item], 'replace');
      }
      return;
    }

    const mode = selection.onItemClick(e, item, items);
    if (mode !== 'open') return;
    if (item.isDir) void navigate(item.path);
    else if (prefs.value.fileOpenAction === 'menu') {
      /* Listing opens the row menu at the click point. */
    } else openFile(item);
  }

  function onItemActivate(item: DavResource) {
    if (item.isDir) void navigate(item.path);
    else openFile(item);
  }

  return {
    listingItems,
    listingParentPath,
    currentPath,
    previewBlobLoader,
    navigate,
    onItemClick,
    onItemActivate,
    requestOpen,
    requestOpenArchive,
    closeArchive,
    downloadItemAny,
    downloadItemsAny,
    openInBrowser,
    openPreviewLocal,
  };
}
