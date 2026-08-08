import { computed, type Ref } from 'vue';
import type { DavClient, DavResource } from '@webdav-client/core';
import type { Platform } from '@webdav-client/platform-api';
import { t } from '../../i18n/index.js';
import { assertBlobDownloadSize } from '../../dav/downloadQueue.js';
import { withBasicAuthInUrl } from '../../preview/streamUrl.js';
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
import { prepareFolderArchiveGet } from '../../dav/folderArchive.js';
import { getFolderArchiveAdapter } from '../../dav/folderArchiveState.js';

export interface ItemDavAccess {
  /** Owning server for this item (pane / tag / href match). */
  resolveServerId: (item: DavResource, hint?: string | null) => string | null;
  /** Connected client for a server id (active or secondary pane), or null. */
  getConnectedClient: (serverId: string | null) => DavClient | null;
  /** Ephemeral client when the server is not open in a pane. */
  getClientFor: (serverId: string) => Promise<DavClient | null>;
  /** Base URL for resolveDavUrl / Open. */
  resolveBaseUrl: (item: DavResource, serverId: string | null) => string | null;
}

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
  /**
   * Filled after dual-pane boot — call sites always go through these helpers
   * so secondary-pane files use the right DAV root.
   */
  itemAccess: ItemDavAccess;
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
    itemAccess,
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
    return async (item: DavResource, signal?: AbortSignal): Promise<Blob> => {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const inner = archive.innerFromVirtualPath(item.path);
      const blob = inner != null ? await archive.extractBlob(inner) : null;
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (!blob) throw new Error(archive.error.value || t('Failed to read archive.'));
      return blob;
    };
  });

  async function clientForItem(
    item: DavResource,
    hint?: string | null,
  ): Promise<DavClient | null> {
    const sid = itemAccess.resolveServerId(item, hint ?? preview.serverId.value);
    const connected = itemAccess.getConnectedClient(sid);
    if (connected) return connected;
    if (sid) return itemAccess.getClientFor(sid);
    return dav.session.value?.client ?? null;
  }

  async function requestOpenArchive(item: DavResource, serverId?: string | null) {
    const client = await clientForItem(item, serverId);
    if (!client) return;
    const prepared = client.prepareGet(item.path);
    const remote = platform.adaptBrowserDavRequest
      ? platform.adaptBrowserDavRequest(prepared.url, prepared.headers)
      : prepared;
    await archive.openFromDav(client, item, { remote });
    if (archive.error.value) toast.error(archive.error.value);
  }

  function closeArchive() {
    void archive.close();
  }

  function downloadItemAny(item: DavResource, serverId?: string | null) {
    if (item.isDir) {
      void (async () => {
        const sid = itemAccess.resolveServerId(item, serverId);
        const adapter =
          getFolderArchiveAdapter(serverId) || getFolderArchiveAdapter(sid);
        if (!adapter) {
          toast.error(
            t('This server cannot download folders as a ZIP archive.'),
          );
          return;
        }
        const client = await clientForItem(item, serverId);
        if (!client) return;
        const prepared = prepareFolderArchiveGet(client, item.path, adapter);
        const remote = platform.adaptBrowserDavRequest
          ? platform.adaptBrowserDavRequest(prepared.url, prepared.headers)
          : { url: prepared.url, headers: prepared.headers };
        downloads.enqueue({
          name: prepared.downloadName,
          remote,
          knownSize: null,
          // Dynamic ZIP streams usually cannot Range-resume.
          resumable: false,
        });
      })();
      return;
    }
    if (isArchiveVirtualPath(item.path)) {
      downloads.enqueue({
        name: item.name,
        knownSize: item.size,
        async load(onProgress, signal) {
          assertBlobDownloadSize(item.size);
          if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
          const inner = archive.innerFromVirtualPath(item.path);
          const blob = inner != null ? await archive.extractBlob(inner) : null;
          if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
          if (!blob) throw new Error(archive.error.value || t('Failed to read archive.'));
          assertBlobDownloadSize(blob.size);
          onProgress(99);
          return blob;
        },
      });
      return;
    }
    void (async () => {
      const client = await clientForItem(item, serverId);
      if (!client) return;
      const prepared = client.prepareGet(item.path);
      const remote = platform.adaptBrowserDavRequest
        ? platform.adaptBrowserDavRequest(prepared.url, prepared.headers)
        : prepared;
      downloads.enqueue({
        name: item.name,
        remote,
        knownSize: item.size,
      });
    })();
  }

  /** Multi-file download with a count/size confirm; single file starts immediately unless `force`. */
  async function downloadItemsAny(
    list: DavResource[],
    opts?: { title?: string; force?: boolean; serverId?: string | null },
  ): Promise<boolean> {
    const hintSid =
      opts?.serverId ||
      (list[0] ? itemAccess.resolveServerId(list[0], opts?.serverId) : null);
    const adapter = getFolderArchiveAdapter(hintSid);
    const files = await confirmBulkDownload(list, dialogs.confirm, {
      ...opts,
      includeFolders: !!adapter,
    });
    if (!files?.length) return false;
    for (const item of files) downloadItemAny(item, opts?.serverId);
    return true;
  }

  async function openLocalFile(item: DavResource, blob: Blob) {
    try {
      await platform.shell.openLocalFile(item.name, blob);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  }

  /** Open DAV resource in a new tab via direct URL (web) or system browser (desktop). */
  async function openInBrowser(item: DavResource, serverId?: string | null) {
    if (item.isDir) return;
    try {
      if (isArchiveVirtualPath(item.path)) {
        assertBlobDownloadSize(item.size);
        const inner = archive.innerFromVirtualPath(item.path);
        const blob = inner != null ? await archive.extractBlob(inner) : null;
        if (!blob) throw new Error(archive.error.value || t('Failed to read archive.'));
        assertBlobDownloadSize(blob.size);
        await openLocalFile(item, blob);
        return;
      }
      const sid = itemAccess.resolveServerId(item, serverId ?? preview.serverId.value);
      const baseUrl =
        itemAccess.resolveBaseUrl(item, sid) || dav.session.value?.baseUrl;
      // Prefer absolute PROPFIND href (same as QR) — never rebuild against the wrong pane.
      const absoluteHref =
        item.href && /^https?:\/\//i.test(item.href) ? item.href : null;
      if (
        platform.shell.kind === 'web' ||
        platform.shell.kind === 'cli-hosted' ||
        platform.shell.kind === 'desktop'
      ) {
        let url =
          absoluteHref ||
          (baseUrl ? platform.resolveDavUrl(baseUrl, item.path) : null);
        if (!url) return;
        if (platform.shell.kind === 'desktop') {
          // Browser needs credentials in the URL (no Authorization header).
          const client = itemAccess.getConnectedClient(sid);
          if (client) {
            const prepared = client.prepareGet(item.path);
            const embedded = withBasicAuthInUrl(url, prepared.headers);
            if (embedded) url = embedded.url;
          }
          await platform.shell.openExternal(url);
          return;
        }
        window.open(url, '_blank', 'noopener,noreferrer');
        return;
      }
      const client = await clientForItem(item, sid);
      if (!client) return;
      assertBlobDownloadSize(item.size);
      const res = await client.get(item.path);
      const blob = await res.blob();
      assertBlobDownloadSize(blob.size);
      await openLocalFile(item, blob);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  }

  async function openPreviewLocal(payload: { item: DavResource; blob: Blob }) {
    if (isArchiveVirtualPath(payload.item.path)) {
      await openLocalFile(payload.item, payload.blob);
      return;
    }
    // Prefer URL open for all hosts that can resolve a DAV URL (no JS buffer).
    await openInBrowser(payload.item, preview.serverId.value);
  }

  /**
   * Apply user pref for opening a file.
   * Browsable archives use the same path as other files (preview / download /
   * browser). Entering archive contents is only via `requestOpenArchive`
   * (context menu «Browse archive»).
   */
  function openFile(item: DavResource, serverId?: string | null) {
    if (item.isDir) return;
    const sid = itemAccess.resolveServerId(item, serverId);
    if (isArchiveVirtualPath(item.path)) {
      preview.show(item, sid);
      return;
    }
    const action = prefs.value.fileOpenAction;
    if (action === 'menu') {
      /* Listing opens the item menu on click; activate falls through to preview. */
      preview.show(item, sid);
      return;
    }
    if (action === 'download') {
      downloadItemAny(item, sid);
      return;
    }
    if (action === 'browser') {
      void openInBrowser(item, sid);
      return;
    }
    preview.show(item, sid);
  }

  function requestOpen(item: DavResource, serverId?: string | null) {
    if (item.isDir) return;
    openFile(item, serverId);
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

  function onItemActivate(item: DavResource, serverId?: string | null) {
    if (item.isDir) void navigate(item.path);
    else openFile(item, serverId);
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
