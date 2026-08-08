import { computed, ref, watch } from 'vue';
import { createDavClient, type DavClient, type DavResource } from '@webdav-client/core';
import { canAddExtraServers, type Platform } from '@webdav-client/platform-api';
import { useAppLog } from './useAppLog.js';
import { useAppPrefs } from './useAppPrefs.js';
import { useArchiveBrowser } from './useArchiveBrowser.js';
import { usePathHistory } from './usePathHistory.js';
import { useItemTags } from './useItemTags.js';
import { usePins } from './usePins.js';
import { useTagBrowse } from './useTagBrowse.js';
import { useClipboard } from './useClipboard.js';
import { useDavSession } from './useDavSession.js';
import { useDialogs } from './useDialogs.js';
import { useFolderTree } from './useFolderTree.js';
import { useMarquee } from './useMarquee.js';
import { usePreview } from './usePreview.js';
import { useSearch } from './useSearch.js';
import { useServerHealth, type ServerHealthTarget } from './useServerHealth.js';
import { useSelection } from './useSelection.js';
import { useServersRegistry, hostLabel } from './useServersRegistry.js';
import { serverColorHex, nextFreeServerColor } from './serverColors.js';
import { useSidebar } from './useSidebar.js';
import { useTheme } from './useTheme.js';
import { usePalette } from './usePalette.js';
import { useDragTransfer } from './useDragTransfer.js';
import { useListingSort } from './useListingSort.js';
import { useOsFileDrop } from './useOsFileDrop.js';
import { useOsPasteUpload } from './useOsPasteUpload.js';
import { useTextEditor } from './useTextEditor.js';
import { useToast } from './useToast.js';
import { useUploadQueue } from './useUploadQueue.js';
import { useDownloadQueue } from './useDownloadQueue.js';
import { useCrossServerQueue } from './useCrossServerQueue.js';
import { invalidateListingCache } from '../dav/listingCache.js';
import { hydrateFolderArchiveFromRecord } from '../dav/folderArchiveSync.js';
import { loadOsDragOutFiles, osDragOutBlockedReason } from '../dav/osDragOut.js';
import { useArchiveIntegration, type ItemDavAccess } from './shell/useArchiveIntegration.js';
import {
  resolveClientForServerId,
  resolveServerIdForItem,
} from '../dav/itemServerResolve.js';
import {
  emptyTransferPlan,
  useFileActions,
  type RelocateState,
  type TransferPlanState,
} from './shell/useFileActions.js';
import { useItemExtras } from './shell/useItemExtras.js';
import { useServerConnect, type ConnectPrefill } from './shell/useServerConnect.js';
import { useShellEffects } from './shell/useShellEffects.js';
import { bindShellHotkeys } from './shell/useShellHotkeys.js';
import { useLocationHashRouting } from './shell/useLocationHashRouting.js';
import { useBootSession } from './shell/useBootSession.js';
import { useSettingsIO } from './shell/useSettingsIO.js';
import { useDualPane } from './shell/useDualPane.js';
import { useBrowserHeader } from './shell/useBrowserHeader.js';
import { usePaneSelection } from './shell/usePaneSelection.js';
import { usePaneNavigation } from './shell/usePaneNavigation.js';
import { t, useI18n } from '../i18n/index.js';
import type { SettingsCategory } from '../browser/settingsCategories.js';

/**
 * Browser / desktop shell controller.
 * Keeps App.vue thin so web + Tauri share the same wiring.
 */
export function useBrowserApp(platform: Platform) {
  const title = platform.config.appName ?? t('WebDAV Client');
  const dialogs = useDialogs();
  const toast = useToast();
  const log = useAppLog();
  const { theme, toggle: toggleTheme, setTheme } = useTheme();
  const palette = usePalette(theme);
  const sidebar = useSidebar();
  const servers = useServersRegistry(platform.secrets);

  const dav = useDavSession(platform, { confirm: dialogs.confirm });
  const selection = useSelection();
  const clipboard = useClipboard();
  const search = useSearch();
  /** Pred: external server → server label; otherwise app name. */
  const treeRootName = computed(() => servers.active.value?.label || title);
  const tree = useFolderTree(treeRootName.value);
  const preview = usePreview();
  const archive = useArchiveBrowser();
  const uploads = useUploadQueue();
  const downloads = useDownloadQueue(platform);
  const crossServerXfers = useCrossServerQueue();

  const showingTree = ref(false);
  const autoTried = ref(false);
  /**
   * Always true until the first restore attempt finishes — avoids a one-frame
   * flash of the connect form before onMounted / activeId checks run.
   */
  const sessionRestoring = ref(true);
  const overlay = ref<'none' | 'settings'>('none');
  const settingsCategory = ref<SettingsCategory>('appearance');
  const connectPrefill = ref<ConnectPrefill>({
    url: '',
    user: '',
    label: '',
    color: nextFreeServerColor([]),
  });
  const connectHeading = ref('Connect to WebDAV');
  const relocate = ref<RelocateState>({
    open: false,
    mode: 'move',
    items: [],
  });
  const transferPlan = ref<TransferPlanState>({ ...emptyTransferPlan });

  const knownServerIds = computed(() => servers.servers.value.map((s) => s.id));
  const pins = usePins(servers.activeId, knownServerIds);
  const itemTags = useItemTags(servers.activeId);
  // Restore folder-ZIP adapters from saved server meta (re-probed on connect).
  for (const s of servers.servers.value) {
    hydrateFolderArchiveFromRecord(s);
  }
  const getClientFor = async (serverId: string) => {
    if (serverId === servers.activeId.value && dav.session.value) {
      return dav.session.value.client;
    }
    const rec = servers.servers.value.find((s) => s.id === serverId);
    if (!rec) return null;
    const password = await servers.getPassword(serverId);
    return createDavClient({
      baseUrl: rec.url,
      auth: rec.user ? { username: rec.user, password } : undefined,
      transport: platform.davTransport,
    });
  };

  const tagBrowse = useTagBrowse({
    tags: itemTags,
    knownServerIds: () => knownServerIds.value,
    activeServerId: () => servers.activeId.value,
    getServerLabel: (id) =>
      servers.servers.value.find((s) => s.id === id)?.label || id,
    getServerColorHex: (id) => serverColorHex(servers.colorOf(id)),
    getClientFor,
  });

  const textEditor = useTextEditor({
    getClient: () => dav.session.value?.client ?? null,
    getBaseUrl: () => dav.session.value?.baseUrl ?? '',
    toast,
    pickAction: dialogs.pickAction,
    confirm: (message, opts) => dialogs.confirm(message, opts),
  });

  const itemExtras = useItemExtras({
    getClient: () => dav.session.value?.client ?? null,
    openEdit: (item) => textEditor.open(item),
    platform,
  });

  const appPrefs = useAppPrefs();
  const dualPane = computed(() => appPrefs.prefs.value.dualPane);
  const { locale: appLocale } = useI18n();

  /** Filled after useDualPane — itemAccess reads these for secondary pane. */
  const dualRef: {
    secondaryServerId: string | null;
    secondaryClient: DavClient | null;
  } = { secondaryServerId: null, secondaryClient: null };

  const itemAccess: ItemDavAccess = {
    resolveServerId(item, hint) {
      const meta = tagBrowse.metaFor(item);
      return resolveServerIdForItem(item, {
        hint,
        tagServerId: meta?.serverId ?? null,
        servers: servers.servers.value,
        activeId: servers.activeId.value,
        activeBaseUrl: dav.session.value?.baseUrl ?? null,
        secondaryId: dualRef.secondaryServerId,
        secondaryBaseUrl: dualRef.secondaryClient?.baseUrl ?? null,
      });
    },
    getConnectedClient(serverId) {
      return resolveClientForServerId(serverId, {
        activeId: servers.activeId.value,
        activeClient: dav.session.value?.client ?? null,
        secondaryId: dualRef.secondaryServerId,
        secondaryClient: dualRef.secondaryClient,
      });
    },
    getClientFor,
    resolveBaseUrl(_item, serverId) {
      if (serverId === servers.activeId.value && dav.session.value) {
        return dav.session.value.baseUrl;
      }
      if (
        serverId &&
        serverId === dualRef.secondaryServerId &&
        dualRef.secondaryClient
      ) {
        return dualRef.secondaryClient.baseUrl;
      }
      const rec = serverId
        ? servers.servers.value.find((s) => s.id === serverId)
        : null;
      return rec?.url ?? dav.session.value?.baseUrl ?? null;
    },
  };

  const archiveIntegration = useArchiveIntegration({
    platform,
    dav,
    archive,
    search,
    selection,
    preview,
    toast,
    tree,
    prefs: appPrefs.prefs,
    downloads,
    dialogs,
    itemAccess,
  });
  const listingSort = useListingSort();

  const serverConnect = useServerConnect({
    dav,
    servers,
    dialogs,
    toast,
    log,
    selection,
    clipboard,
    search,
    showingTree,
    connectPrefill,
    connectHeading,
    canAddServer: () => canAddExtraServers(platform.config),
  });

  const dual = useDualPane({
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
  });

  const {
    focusedPane,
    searchPane,
    pathSync,
    isPathSyncLocked,
    secondaryServerId,
    secondaryClient,
    secondary,
    secondarySelection,
    tagBrowseShowingA,
    tagBrowseMirrored,
    tagBrowseOnA,
    tagBrowseOnB,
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
    setSecondaryServer,
    equalizePathToRight,
    equalizePathToLeft,
    setPathSync,
    togglePathSync,
    focusPane,
    setDualPane,
  } = dual;

  /** DAV folder history (archive inner paths stay out — reopen is not a path alone). */
  const historyPathA = computed(() => dav.path.value || '/');
  const historyPathB = computed(() => secondary.path.value || '/');

  const pathHistoryA = usePathHistory(historyPathA, {
    suppress: () => isPathSyncLocked(),
  });
  const pathHistoryB = usePathHistory(historyPathB, {
    suppress: () => isPathSyncLocked(),
  });

  watch(
    () => servers.activeId.value,
    (id, prev) => {
      if (prev != null && id !== prev) pathHistoryA.reset();
    },
  );
  watch(secondaryServerId, (id, prev) => {
    if (prev != null && id !== prev) pathHistoryB.reset();
  });

  watch(
    [secondaryServerId, secondaryClient],
    () => {
      dualRef.secondaryServerId = secondaryServerId.value;
      dualRef.secondaryClient = secondaryClient.value;
    },
    { immediate: true },
  );

  const serverHealth = useServerHealth({
    dialogs,
    toast,
    enabled: () => appPrefs.prefs.value.serverHealthCheck,
    /** Only servers currently open in a pane (A, and B when dual) — never the whole registry. */
    targets: () => {
      const out: ServerHealthTarget[] = [];
      const seen = new Set<string>();
      const push = (id: string | null | undefined, client: DavClient | null | undefined) => {
        if (!id || !client || seen.has(id)) return;
        seen.add(id);
        const rec = servers.servers.value.find((s) => s.id === id);
        out.push({
          id,
          label: rec?.label || hostLabel(client.baseUrl) || id,
          colorHex: serverColorHex(servers.colorOf(id)),
          client,
        });
      };
      push(servers.activeId.value, dav.session.value?.client);
      if (dualPane.value) {
        push(secondaryServerId.value, secondaryClient.value);
      }
      return out;
    },
  });

  const paneSelection = usePaneSelection({
    appPrefs,
    dualPane,
    selection,
    secondarySelection,
    listingItems,
    secondaryListingItems,
  });

  const {
    selectionChrome,
    secondarySelectionChrome,
    primarySelectionChrome,
    claimPaneSelection,
    selectAllOnPane,
    toggleOnPane,
  } = paneSelection;

  const header = useBrowserHeader({
    title,
    platform,
    overlay,
    settingsCategory,
    selectionChrome,
    dualPane,
    focusedPane,
    searchPane,
    selection,
    secondarySelection,
    listingItems,
    secondaryListingItems,
    tagBrowseShowingA,
    tagBrowseMirrored,
    tagBrowse,
    archive,
    search,
    dav,
    servers,
    sessionRestoring,
    secondary,
  });

  const {
    headerTitle,
    headerBrandSubtitle,
    headerSubtitle,
    primaryPaneStatus,
    secondaryPaneStatus,
    hostHint,
    accountDisplayName,
    accountHostLine,
    canLogout,
    onAccountLogout,
  } = header;

  const canAddServer = computed(() => canAddExtraServers(platform.config));

  const treeRoots = computed(() => {
    void tree.revision.value;
    return [tree.root.value];
  });

  const fileActions = useFileActions({
    dav,
    dialogs,
    toast,
    clipboard,
    selection,
    listingItems,
    relocate,
    transferPlan,
    downloadItems: (list) => archiveIntegration.downloadItemsAny(list),
    activeServerId: () => servers.activeId.value,
    getClientFor,
    crossServerQueue: crossServerXfers,
    serverLabel: (id) =>
      (id ? servers.servers.value.find((s) => s.id === id)?.label : null) ||
      id ||
      '',
    adaptBrowserPut: platform.adaptBrowserDavRequest
      ? (url, headers) => platform.adaptBrowserDavRequest!(url, headers)
      : undefined,
    getPasteDest: () => {
      if (dualPane.value && focusedPane.value === 'b') {
        return {
          path: secondary.path.value,
          serverId: secondaryServerId.value ?? servers.activeId.value,
        };
      }
      return { path: dav.path.value, serverId: servers.activeId.value };
    },
    clearAllSelections: () => {
      secondarySelection.clear();
    },
    async onAfterTransfer() {
      secondarySelection.clear();
      invalidateListingCache();
      await dav.reload();
      if (dualPane.value && secondaryClient.value) await secondary.reload();
    },
  });

  const navigation = usePaneNavigation({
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
    crossServerQueue: crossServerXfers,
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
  });

  const {
    treeRefreshing,
    onNeedServer,
    onOpenTree,
    onTreeToggle,
    onRefreshTree,
    onUpload,
    onUploadPickFiles,
    onUploadPickFolder,
    onUploadShowError,
    onOpenSearch,
    openTagFilter,
    onHome,
    navigate,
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
  } = navigation;

  async function navigateHistoryPath(pane: 'a' | 'b', path: string) {
    focusPane(pane);
    if (pane === 'b') {
      dismissTagBrowseOn('b');
      if (search.active.value && searchPane.value === 'b') search.exit();
      await secondary.openPath(path);
      return;
    }
    dismissTagBrowseOn('a');
    if (search.active.value && searchPane.value === 'a') search.exit();
    await navigate(path);
  }

  async function onHistoryBack(pane?: 'a' | 'b') {
    const id = pane ?? focusedPane.value;
    // Opening an archive does not change dav.path — treat dismiss as one Back step.
    if (id === 'a' && archive.open.value) {
      focusPane('a');
      archive.close();
      return;
    }
    const hist = id === 'b' ? pathHistoryB : pathHistoryA;
    await hist.goBack((p) => navigateHistoryPath(id, p));
  }

  async function onHistoryForward(pane?: 'a' | 'b') {
    const id = pane ?? focusedPane.value;
    const hist = id === 'b' ? pathHistoryB : pathHistoryA;
    await hist.goForward((p) => navigateHistoryPath(id, p));
  }

  /** Toolbar: Back also enabled while an archive is open on A. */
  const canHistoryBackA = computed(
    () => pathHistoryA.canGoBack.value || archive.open.value,
  );
  const canHistoryForwardA = pathHistoryA.canGoForward;
  const canHistoryBackB = pathHistoryB.canGoBack;
  const canHistoryForwardB = pathHistoryB.canGoForward;

  function paneServerFromEl(el: HTMLElement): string | null {
    const pane = el.closest('.wd-pane[data-pane-server]') as HTMLElement | null;
    const attr = pane?.getAttribute('data-pane-server');
    if (attr) return attr;
    return servers.activeId.value;
  }

  const marquee = useMarquee({
    getItems: () =>
      dualPane.value && focusedPane.value === 'b'
        ? secondaryListingItems.value
        : listingItems.value,
    selectMany: (items, mode) => {
      if (dualPane.value && focusedPane.value === 'b') {
        claimPaneSelection('b');
        secondarySelection.selectMany(items, mode);
      } else {
        claimPaneSelection('a');
        selection.selectMany(items, mode);
      }
    },
    clear: () => {
      if (dualPane.value && focusedPane.value === 'b') secondarySelection.clear();
      else selection.clear();
    },
    getRoot: () =>
      document.querySelector(
        dualPane.value
          ? `.wd-pane[data-pane="${focusedPane.value}"]`
          : '.wd-pane[data-pane="a"]',
      ),
  });

  const drag = useDragTransfer({
    collectEntries(item, sourceEl) {
      const pane = sourceEl.closest('.wd-pane') as HTMLElement | null;
      const paneId = pane?.getAttribute('data-pane');
      if (paneId === 'b' && dualPane.value) {
        const secSel = secondarySelection.selectedItems(secondary.items.value);
        if (secSel.length && secSel.some((s) => s.path === item.path)) return secSel;
        return [item];
      }
      const primarySel = selection.selectedItems(listingItems.value);
      if (primarySel.length && primarySel.some((s) => s.path === item.path)) {
        return primarySel;
      }
      return [item];
    },
    resolveSourceServer: (el) => paneServerFromEl(el),
    onBlocked(reason) {
      toast.error(reason);
    },
    async onDrop(list, destPath, mode, meta) {
      await fileActions.onDragDrop(list, destPath, mode, meta);
    },
    ...(platform.shell.dragOutFiles
      ? {
          osDragOut: {
            async prepare(list, signal) {
              const blocked = osDragOutBlockedReason(list);
              if (blocked) return null;
              const client = dav.session.value?.client;
              if (!client) return null;
              return loadOsDragOutFiles(client, list, signal);
            },
            async start(files) {
              await platform.shell.dragOutFiles!(files);
            },
            onError(message) {
              toast.error(message);
            },
          },
        }
      : {}),
  });

  function canReceiveOsFiles() {
    return !!dav.session.value && !archive.open.value && !drag.active.value;
  }

  const osFileDrop = useOsFileDrop((files) => onUpload(files), canReceiveOsFiles, {
    platform,
    async onDropPaths(paths) {
      const ctx = navigation.uploadCtx();
      if (!ctx || !platform.shell.expandUploadPaths) return;
      // Keep TransferDock mounted while we expand paths / enqueue.
      uploads.open();
      try {
        const items = await platform.shell.expandUploadPaths(paths);
        if (items.length) await uploads.enqueuePaths(items, ctx);
      } catch (err) {
        console.error('[os-drop-paths]', err);
        toast.error(err instanceof Error ? err.message : String(err));
      }
    },
  });
  useOsPasteUpload({
    isActive: canReceiveOsFiles,
    prompt: dialogs.prompt,
    onFiles: (files) => onUpload(files),
  });

  useShellEffects({
    dav,
    tree,
    search,
    selection,
    clipboard,
    archive,
    showingTree,
    overlay,
    sessionRestoring,
    log,
    title,
    treeRootName,
  });

  watch(
    headerTitle,
    (h) => {
      if (typeof document === 'undefined') return;
      if (sessionRestoring.value) {
        document.title = title;
        return;
      }
      document.title = h && h !== title ? `${h} · ${title}` : title;
    },
    { immediate: true },
  );

  const {
    writeLocationHash,
    applyLocationHash,
    isApplyingHash,
    enterSettings,
    openSettings,
    closeOverlay,
    setSettingsCategory,
    normalizeLocationForMount,
  } = useLocationHashRouting({
    platform,
    dav,
    servers,
    archive,
    archiveIntegration,
    serverConnect,
    tagBrowse,
    selection,
    sidebar,
    overlay,
    settingsCategory,
    showingTree,
    sessionRestoring,
    openTagFilter,
  });

  useBootSession({
    platform,
    dav,
    servers,
    serverConnect,
    dialogs,
    toast,
    autoTried,
    sessionRestoring,
    connectPrefill,
    enterSettings,
    openTagFilter,
    writeLocationHash,
    applyLocationHash,
    isApplyingHash,
    normalizeLocationForMount,
  });

  const qr = ref<{ open: boolean; url: string; filename: string }>({
    open: false,
    url: '',
    filename: '',
  });

  function showQr(item: DavResource) {
    const meta = tagBrowse.metaFor(item);
    const raw = meta?.realHref || item.href || item.path;
    let url = raw;
    try {
      if (/^https?:\/\//i.test(raw)) {
        url = raw;
      } else {
        const sid = itemAccess.resolveServerId(item, preview.serverId.value);
        const base =
          itemAccess.resolveBaseUrl(item, sid) || dav.session.value?.baseUrl;
        url = base
          ? platform.resolveDavUrl(base, item.path)
          : new URL(raw, window.location.href).href;
      }
    } catch {
      /* keep raw */
    }
    qr.value = { open: true, url, filename: item.name };
  }

  function closeQr() {
    qr.value = { open: false, url: '', filename: '' };
  }

  bindShellHotkeys({
    preview,
    overlay,
    dav,
    archive,
    dialogs,
    relocate,
    search,
    selection,
    listingItems,
    clipboard,
    stageCopyItems: fileActions.stageCopyItems,
    stageCutItems: fileActions.stageCutItems,
    onPaste: fileActions.onPaste,
    onSelDelete: fileActions.onSelDelete,
    closeOverlay,
    goHome: onHome,
    goUp: () => {
      if (dualPane.value && focusedPane.value === 'b') {
        const parent = secondary.parentPath.value;
        if (parent != null) void secondary.openPath(parent);
        return;
      }
      const parent = listingParentPath.value;
      if (parent != null) void navigate(parent);
    },
    goBack: () => {
      void onHistoryBack();
    },
    goForward: () => {
      void onHistoryForward();
    },
    getFocusCtx: () => {
      if (dualPane.value && focusedPane.value === 'b') {
        return {
          selection: secondarySelection,
          items: secondaryListingItems,
          serverId: secondaryServerId.value,
          onSelDelete: async () => {
            await onSecondarySelDelete();
          },
          refresh: () => secondary.reload(),
          beforeSelect: () => claimPaneSelection('b'),
        };
      }
      return {
        selection,
        items: listingItems,
        serverId: servers.activeId.value,
        onSelDelete: fileActions.onSelDelete,
        refresh: () => dav.reload(),
        beforeSelect: () => claimPaneSelection('a'),
      };
    },
  });

  async function onRemoveServer(id: string) {
    const existed = servers.servers.value.some((s) => s.id === id);
    await serverConnect.onRemoveServer(id);
    if (existed && !servers.servers.value.some((s) => s.id === id)) {
      pins.purgeServer(id);
      itemTags.purgeServer(id);
    }
  }

  const settingsIO = useSettingsIO({
    platform,
    servers,
    pins,
    itemTags,
    palette,
    appPrefs,
    listingSort,
    theme,
    setTheme,
    appLocale,
    dialogs,
    toast,
    closeOverlay,
  });
  const {
    requestLocale,
    requestResetColors,
    requestResetAllSettings,
    exportSettings,
    importSettings,
    onSetColor,
    onSetOpacity,
  } = settingsIO;

  function requestProperties(item: DavResource, serverId?: string | null) {
    const meta = tagBrowse.metaFor(item);
    const sid = serverId || meta?.serverId || servers.activeId.value;
    const serverLabel =
      (sid
        ? servers.servers.value.find((s) => s.id === sid)?.label
        : null) ||
      meta?.serverLabel ||
      servers.active.value?.label ||
      null;
    void itemExtras.requestProperties(item, { serverLabel });
  }

  /** Selection toolbar / context menu → single or aggregate properties sheet. */
  function requestSelectionProperties(pane: 'a' | 'b' = 'a') {
    const list =
      pane === 'b'
        ? secondarySelection.selectedItems(secondaryListingItems.value)
        : selection.selectedItems(listingItems.value);
    if (!list.length) return;
    const sid =
      pane === 'b'
        ? secondaryServerId.value || servers.activeId.value
        : servers.activeId.value;
    const serverLabel =
      (sid
        ? servers.servers.value.find((s) => s.id === sid)?.label
        : null) ||
      servers.active.value?.label ||
      null;
    void itemExtras.requestPropertiesMany(list, { serverLabel });
  }

  function onPreviewNavigate(item: DavResource) {
    preview.show(item, preview.serverId.value);
  }

  const previewClient = computed(() => {
    const item = preview.item.value;
    const sid = item
      ? itemAccess.resolveServerId(item, preview.serverId.value)
      : preview.serverId.value;
    const connected = itemAccess.getConnectedClient(sid);
    if (connected) return connected;
    // Never serve the active/left client for an item we know belongs elsewhere
    // (cross-server copy → preview 404 on the wrong host).
    if (sid && sid !== servers.activeId.value) return null;
    return dav.session.value?.client ?? null;
  });

  const previewListingItems = computed(() => {
    const sid = preview.serverId.value;
    if (sid && sid === secondaryServerId.value) {
      return secondaryListingItems.value;
    }
    return listingItems.value;
  });

  /** Confirms discarding unsaved changes before closing the text editor. */
  async function onEditorClose() {
    if (textEditor.dirty.value) {
      const ok = await dialogs.confirm(t('Discard unsaved changes?'), {
        title: t('Unsaved changes'),
        okLabel: t('Discard'),
        cancelLabel: t('Keep editing'),
        icon: 'warning',
        danger: true,
      });
      if (!ok) return;
    }
    textEditor.close();
  }

  return {
    platform,
    title,
    headerTitle,
    headerSubtitle,
    headerBrandSubtitle,
    primaryPaneStatus,
    secondaryPaneStatus,
    hostHint,
    accountDisplayName,
    accountHostLine,
    canLogout,
    canAddServer,
    onAccountLogout,
    sessionRestoring,
    dav,
    dialogs,
    toast,
    log,
    theme,
    toggleTheme,
    palette,
    sidebar,
    selection,
    selectionChrome,
    clipboard,
    search,
    dualPane,
    focusedPane,
    focusPane,
    setDualPane,
    searchPane,
    secondary,
    secondaryServerId,
    setSecondaryServer,
    secondaryClient,
    secondarySelection,
    secondaryListingItems,
    secondaryListingParentPath,
    secondaryCurrentPath,
    secondaryListingBusy,
    secondarySelectionHasFiles,
    equalizePathToRight,
    equalizePathToLeft,
    pathSync,
    setPathSync,
    togglePathSync,
    tagBrowseMirrored,
    tagBrowseShowingA,
    selectAllOnPane,
    toggleOnPane,
    claimPaneSelection,
    secondarySelectionChrome,
    primarySelectionChrome,
    onSecondaryItemClick,
    onSecondaryItemActivate,
    onSecondarySelDelete,
    onSecondarySelDownload,
    onSecondarySelMove,
    tree,
    servers,
    archive,
    showingTree,
    relocate,
    preview,
    overlay,
    connectPrefill,
    connectHeading,
    connectPanel: serverConnect.connectPanel,
    treeRefreshing,
    transferPlan,
    uploads,
    downloads,
    crossServerXfers,
    osDropHover: osFileDrop.dragging,
    listingItems,
    listingParentPath,
    currentPath,
    listingSort,
    selectionHasFiles,
    treeRoots,
    previewBlobLoader: archiveIntegration.previewBlobLoader,
    previewClient,
    previewListingItems,
    marquee,
    drag,
    navigate,
    onOpenTree,
    onNeedServer,
    onTreeToggle,
    onConnect: serverConnect.onConnect,
    onAddServer: serverConnect.onAddServer,
    onEditServer: serverConnect.onEditServer,
    closeConnectPanel: serverConnect.closeConnectPanel,
    onConnectPanelSubmit: serverConnect.onConnectPanelSubmit,
    onActivateServer: activateServerOnLeft,
    onRemoveServer,
    openPin,
    openTransferDest,
    openSettings,
    closeOverlay,
    settingsCategory,
    setSettingsCategory,
    stageCopyItems: fileActions.stageCopyItems,
    stageCutItems: fileActions.stageCutItems,
    onPaste: fileActions.onPaste,
    requestMove: fileActions.requestMove,
    onSelMove: fileActions.onSelMove,
    relocateCancel: fileActions.relocateCancel,
    relocateApply: fileActions.relocateApply,
    transferPlanCancel: fileActions.transferPlanCancel,
    transferPlanApply: fileActions.transferPlanApply,
    requestRename: fileActions.requestRename,
    requestMkdir,
    requestMkfile,
    onItemClick,
    onItemActivate,
    onRefresh,
    requestOpen: archiveIntegration.requestOpen,
    requestOpenArchive: archiveIntegration.requestOpenArchive,
    closeArchive: archiveIntegration.closeArchive,
    downloadItemAny: archiveIntegration.downloadItemAny,
    downloadItemsAny: archiveIntegration.downloadItemsAny,
    openPreviewLocal: archiveIntegration.openPreviewLocal,
    openInBrowser: archiveIntegration.openInBrowser,
    onPreviewNavigate,
    onUpload,
    onUploadPickFiles,
    onUploadPickFolder,
    onUploadShowError,
    onSelDelete: fileActions.onSelDelete,
    onSelDownload: fileActions.onSelDownload,
    onOpenSearch,
    onHome,
    onHistoryBack,
    onHistoryForward,
    canHistoryBackA,
    canHistoryForwardA,
    canHistoryBackB,
    canHistoryForwardB,
    showQr,
    closeQr,
    qr,
    onDisconnect: serverConnect.onDisconnect,
    onRefreshTree,
    requestLocale,
    requestResetColors,
    requestResetAllSettings,
    onSetColor,
    onSetOpacity,
    applyPreset: palette.applyPreset,
    appPrefs,
    serverHealth,
    pins,
    itemTags,
    tagBrowse,
    openTagFilter,
    exportSettings,
    importSettings,
    folderProps: itemExtras.folderProps,
    requestProperties,
    requestSelectionProperties,
    closeProperties: itemExtras.closeProperties,
    requestEdit: itemExtras.requestEdit,
    textEditor,
    onEditorClose,
  };
}
