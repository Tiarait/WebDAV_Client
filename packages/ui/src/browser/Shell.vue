<script setup lang="ts">
import { computed, inject, ref } from 'vue';
import ConnectForm from '../connect/ConnectForm.vue';
import BrandCredit from './BrandCredit.vue';
import { t, useI18n } from '../i18n/index.js';
import BrowsePane from './BrowsePane.vue';
import QrDialog from './QrDialog.vue';
import SelectionMenu from './SelectionMenu.vue';
import SettingsPanel from './SettingsPanel.vue';
import ShellOverlays from './ShellOverlays.vue';
import Sidebar from './Sidebar.vue';
import Topbar from './Topbar.vue';
import TransferDock from './TransferDock.vue';
import { browserAppKey } from './browserAppKey.js';
import { tagHex } from '../composables/useItemTags.js';
import { serverColorHex } from '../composables/serverColors.js';
import { useShellPaneLayout } from './useShellPaneLayout.js';
import { useViewMode } from './viewMode.js';

const app = (() => {
  const injected = inject(browserAppKey);
  if (!injected) throw new Error('Shell requires browserAppKey');
  return injected;
})();
const { locale } = useI18n();

const title = app.headerTitle;
const subtitle = app.headerSubtitle;
const brandSubtitle = app.headerBrandSubtitle;
const primaryPaneStatus = app.primaryPaneStatus;
const secondaryPaneStatus = app.secondaryPaneStatus;
const accountDisplayName = app.accountDisplayName;
const accountHostLine = app.accountHostLine;
const canLogout = app.canLogout;
const connected = computed(() => !!app.dav.session.value);
const sessionRestoring = app.sessionRestoring;
const path = app.currentPath;
const relocateStartPath = computed(() =>
  app.tagBrowseShowingA.value ? '/' : path.value || '/',
);
const items = app.listingItems;
const listingParentPath = app.listingParentPath;
const busy = computed(() => app.dav.busy.value || app.tagBrowse.loading.value);
const error = app.dav.error;
const theme = app.theme;
const presetUrl = computed(() => app.connectPrefill.value.url || app.platform.config.davBaseUrl || '');
const presetUser = computed(() => app.connectPrefill.value.user);
const presetLabel = computed(() => app.connectPrefill.value.label);
const presetColor = computed(() => app.connectPrefill.value.color ?? null);
const takenColors = computed(() => app.servers.takenColors(app.connectPanel.value.mode === 'edit' ? app.connectPanel.value.serverId : null));
const connectHeading = app.connectHeading;
const connectPanel = app.connectPanel;
const hideConnectUrl = computed(() => {
  const panel = connectPanel.value;
  if (panel?.open && panel.mode === 'edit' && panel.serverId) {
    return !!app.servers.servers.value.find((s) => s.id === panel.serverId)?.locked;
  }
  return !!(app.platform.config.builtinLocked && app.platform.config.davBaseUrl);
});
const treeRefreshing = app.treeRefreshing;
const hamburgerOpen = app.sidebar.hamburgerOpen;
const sidebarExpanded = app.sidebar.expanded;
const showingTree = app.showingTree;
const treeRoots = app.treeRoots;
const treeActivePath = app.tree.activePath;
const davClient = computed(() => app.dav.session.value?.client ?? null);
const relocate = app.relocate;
const transferPlan = app.transferPlan;
const folderProps = app.folderProps;
const textEditor = computed(() => ({
  open: app.textEditor.state.value.open,
  item: app.textEditor.state.value.item,
  text: app.textEditor.state.value.text,
  dirty: app.textEditor.dirty.value,
  loading: app.textEditor.state.value.loading,
  saving: app.textEditor.state.value.saving,
  error: app.textEditor.state.value.error,
  byteSize: app.textEditor.state.value.byteSize,
  perfMode: app.textEditor.state.value.perfMode,
  fromDraft: app.textEditor.state.value.fromDraft,
  conflict: app.textEditor.conflict.value,
}));
const preview = computed(() => ({ open: app.preview.open.value, item: app.preview.item.value }));
const previewBlobLoader = app.previewBlobLoader;
const archiveOpen = app.archive.open;
const sortOrder = app.listingSort.order;
const sortDir = app.listingSort.dir;
const prompt = computed(() => ({ open: app.dialogs.promptOpen.value, request: app.dialogs.promptReq.value }));
const confirm = computed(() => ({ open: app.dialogs.confirmOpen.value, request: app.dialogs.confirmReq.value }));
const action = computed(() => ({ open: app.dialogs.actionOpen.value, request: app.dialogs.actionReq.value }));
const toastMessage = app.toast.message;
const toastKind = app.toast.kind;
const toastVisible = app.toast.visible;
const toastId = app.toast.id;
const selectionCount = app.selection.count;
const selectionHasFiles = app.selectionHasFiles;
const selectionActive = app.primarySelectionChrome;
const isSelected = app.selection.isSelected;
const searchActive = app.search.active;
const searchPane = app.searchPane;
const searchActiveA = computed(() => searchActive.value && searchPane.value === 'a');
const searchActiveB = computed(() => searchActive.value && searchPane.value === 'b');
const searchQuery = app.search.query;
const searchScope = app.search.scope;
const searching = app.search.searching;
const hasClipboard = app.clipboard.hasClipboard;
const marqueeRect = app.marquee.rect;
const servers = app.servers.servers;
const activeServerId = app.servers.activeId;
const pins = app.pins.pins;
const tagBrowseActive = app.tagBrowseShowingA;
const tagBrowseMirrored = app.tagBrowseMirrored;
const tagBrowseColor = computed(() => tagHex(app.tagBrowse.activeColor.value));
const tagBrowseServerColorFor = (item: (typeof app.listingItems.value)[number]) => app.tagBrowse.metaFor(item)?.serverColorHex ?? null;
const overlay = app.overlay;
const settingsCategory = app.settingsCategory;
const settingsPalette = app.palette.currentPalette;
const settingsActivePresetId = app.palette.activePresetId;
const settingsOpacity = app.palette.opacity;
const prefs = app.appPrefs.prefs;
const dualPane = app.dualPane;
const focusedPane = app.focusedPane;
const secondaryPath = app.secondaryCurrentPath;
const secondaryItems = app.secondaryListingItems;
const secondaryParentPath = app.secondaryListingParentPath;
const secondaryBusy = app.secondaryListingBusy;
const secondaryError = app.secondary.error;
const secondarySelectionCount = app.secondarySelection.count;
const secondarySelectionHasFiles = app.secondarySelectionHasFiles;
const secondarySelectionActive = app.secondarySelectionChrome;
const secondaryServerId = app.secondaryServerId;
const primaryServerId = computed(() => app.servers.activeId.value);
const dragActive = app.drag.active;
const dragEntries = app.drag.entries;
const dragPointer = app.drag.pointer;
const dropTarget = app.drag.dropTarget;
const dropInvalid = app.drag.dropInvalid;
const osDropHover = app.osDropHover;
const uploads = computed(() => ({ visible: app.uploads.visible.value, collapsed: app.uploads.collapsed.value, rows: app.uploads.rows.value, busy: app.uploads.busy.value, canceling: app.uploads.canceling.value, expandRequest: app.uploads.expandRequest.value }));
const downloads = computed(() => ({ visible: app.downloads.visible.value, collapsed: app.downloads.collapsed.value, rows: app.downloads.rows.value, busy: app.downloads.busy.value, canceling: app.downloads.canceling.value }));
const qrOpen = computed(() => app.qr.value.open);
const qrUrl = computed(() => app.qr.value.url);
const qrFilename = computed(() => app.qr.value.filename);
const anyBusy = computed(() => busy.value || (dualPane.value && secondaryBusy.value));

const {
  panesRef,
  paneCollapsed,
  resizeTip,
  dualSideBySide,
  panesClass,
  panesStyle,
  pathSync,
  midMenuOpen,
  midMenuEl,
  midMenuBtnRef,
  midMenuPos,
  onMidLeftClick,
  onMidRightClick,
  toggleMidMenu,
  onMidEqualizeRight,
  onMidEqualizeLeft,
  onMidTogglePathSync,
  onPaneResizeStart,
} = useShellPaneLayout({
  dualPane,
  focusedPane,
  pathSync: app.pathSync,
  focusPane: (id) => app.focusPane(id),
  equalizePathToRight: () => app.equalizePathToRight(),
  equalizePathToLeft: () => app.equalizePathToLeft(),
  togglePathSync: () => app.togglePathSync(),
});

const showPaneServerPicker = computed(
  () => dualPane.value && servers.value.length > 1,
);
const paneServerOptions = computed(() =>
  servers.value.map((s) => ({
    id: s.id,
    label: s.label,
    color: serverColorHex(s.color),
  })),
);

async function onPickPaneServerA(id: string) {
  app.focusPane('a');
  await app.onActivateServer(id);
}

async function onPickPaneServerB(id: string) {
  await app.setSecondaryServer(id, app.secondary.path.value || '/');
}

const viewA = useViewMode();
const viewB = useViewMode('b');
const {
  viewMode,
  viewSize,
  setViewMode,
  setViewSize,
  reset: resetViewA,
} = viewA;
const {
  viewMode: viewModeB,
  viewSize: viewSizeB,
  setViewMode: setViewModeB,
  setViewSize: setViewSizeB,
  reset: resetViewB,
} = viewB;
function onResetAllSettings() {
  resetViewA();
  resetViewB();
  app.requestResetAllSettings();
}
function onToggleMenu() { const closing = app.sidebar.hamburgerOpen.value; app.sidebar.toggleHamburger(); if (closing) app.showingTree.value = false; }
function requestCurrentFolderProperties() {
  void app.requestProperties(currentFolderResource());
}
function requestCurrentFolderQr() {
  app.showQr(currentFolderResource());
}
function currentFolderResource() {
  const current =
    dualPane.value && focusedPane.value === 'b'
      ? tagBrowseMirrored.value
        ? app.secondary.path.value || '/'
        : secondaryPath.value || '/'
      : app.tagBrowseShowingA.value
        ? app.dav.path.value || '/'
        : app.currentPath.value || '/';
  const parts = current.split('/').filter(Boolean);
  return {
    href: current,
    path: current,
    name: parts.length ? parts[parts.length - 1]! : '/',
    isDir: true,
    size: null,
    mime: null,
    etag: null,
    modified: null,
    created: null,
    permissions: null,
    childCount: null,
    quotaAvailable: null,
    quotaUsed: null,
  };
}
function requestPinProperties(pin: (typeof app.pins.pins.value)[number]) {
  const pinPath = pin.path.endsWith('/') ? pin.path : `${pin.path}/`;
  void app.requestProperties({ href: pinPath, path: pinPath, name: pin.name, isDir: true, size: null, mime: null, etag: null, modified: null, created: null, permissions: null, childCount: null, quotaAvailable: null, quotaUsed: null }, pin.serverId);
}
function onDownloadAll() {
  const files = app.listingItems.value.filter((item) => !item.isDir);
  if (files.length) {
    void app.downloadItemsAny(files, { title: t('Download all files'), force: true });
  }
}
function onSecondaryDownloadAll() {
  const files = secondaryItems.value.filter((item) => !item.isDir);
  if (files.length) {
    void app.downloadItemsAny(files, { title: t('Download all files'), force: true });
  }
}
async function onSecondaryDelete(item: (typeof app.listingItems.value)[number]) {
  const ok = await app.dav.deleteItem(item);
  if (ok) {
    await app.secondary.reload();
    await app.dav.reload();
  }
}
async function onEditorSave() { if (await app.textEditor.save()) void app.dav.reload(); }
async function onEditorReload() {
  const item = app.textEditor.state.value.item;
  if (item) await app.textEditor.open(item);
}
async function onEditorCompare() {
  await app.textEditor.compareWithServer();
}
async function onEditorConflictOverwrite() {
  if (await app.textEditor.resolveConflict('overwrite')) void app.dav.reload();
}
async function onEditorConflictServer() {
  await app.textEditor.resolveConflict('server');
}
function onEditorConflictCancel() {
  void app.textEditor.resolveConflict('cancel');
}
async function onPreviewDelete(item: (typeof app.listingItems.value)[number]) { await app.dav.deleteItem(item); app.preview.close(); }
const paneARef = ref<{ openMoreAt: (x: number, y: number) => void } | null>(null);
const paneBRef = ref<{ openMoreAt: (x: number, y: number) => void } | null>(null);
const selMenuRef = ref<{ openAt: (x: number, y: number) => void } | null>(null);
function openSelectionMenuAt(x: number, y: number) { selMenuRef.value?.openAt(x, y); }
function onPaneSurfaceMenu(pane: 'a' | 'b', x: number, y: number) {
  app.focusPane(pane);
  const active = pane === 'b' ? secondarySelectionActive.value : selectionActive.value;
  if (active) selMenuRef.value?.openAt(x, y);
  else (pane === 'b' ? paneBRef.value : paneARef.value)?.openMoreAt(x, y);
}
function onSecondaryPaste() {
  app.focusPane('b');
  void app.onPaste();
}
function onPrimaryPaste() {
  app.focusPane('a');
  void app.onPaste();
}
</script>

<template>
  <main :data-i18n="locale">
    <Topbar
      :title="title"
      :subtitle="subtitle"
      :brand-subtitle="brandSubtitle"
      :hamburger-open="hamburgerOpen"
      :theme="theme"
      :dual-pane="dualPane"
      :display-name="accountDisplayName"
      :host-line="accountHostLine"
      :can-logout="canLogout"
      :selection-active="app.selectionChrome.value"
      @toggle-menu="onToggleMenu()"
      @toggle-theme="app.toggleTheme()"
      @set-dual-pane="app.setDualPane($event)"
      @open-settings="(app.openSettings(), app.sidebar.closeMobile())"
      @logout="app.onAccountLogout()"
      @pick-lang="app.requestLocale($event)"
    />
    <div class="wd-shell">
      <Sidebar
        :connected="connected"
        :expanded="sidebarExpanded"
        :showing-tree="showingTree"
        :tree-roots="treeRoots"
        :tree-active-path="treeActivePath"
        :tree-refreshing="treeRefreshing"
        :servers="servers"
        :active-server-id="activeServerId"
        :pins="pins"
        :tag-browse-active="app.tagBrowse.active.value"
        :tag-browse-color="tagBrowseColor"
        :search-active="searchActive"
        :settings-open="overlay === 'settings'"
        :settings-category="settingsCategory"
        @home="app.onHome()"
        @open-tree="app.onOpenTree()"
        @need-server="app.onNeedServer()"
        @close-tree="(app.showingTree.value = false, app.sidebar.closeMobile())"
        @refresh-tree="app.onRefreshTree()"
        @open-path="app.navigate($event)"
        @open-pin="app.openPin($event)"
        @unpin="app.pins.unpin($event.path, $event.serverId)"
        @pin-qr="app.showQr($event)"
        @pin-properties="requestPinProperties($event)"
        @pick-tag-filter="app.openTagFilter($event)"
        @toggle-node="app.onTreeToggle($event)"
        @add-server="app.onAddServer()"
        @activate-server="app.onActivateServer($event)"
        @edit-server="app.onEditServer($event)"
        @remove-server="app.onRemoveServer($event)"
        @reorder-servers="app.servers.reorder($event)"
        @reorder-pins="app.pins.reorder($event)"
        @open-settings="app.openSettings()"
        @close-settings="app.closeOverlay()"
        @pick-settings-category="app.setSettingsCategory($event)"
        @tree-delete="app.dav.deleteItem($event)"
        @tree-rename="app.requestRename($event)"
        @tree-move="app.requestMove($event)"
        @tree-copy="app.stageCopyItems([$event])"
        @tree-cut="app.stageCutItems([$event])"
        @tree-select="app.selection.toggle($event)"
        @tree-properties="app.requestProperties($event)"
        @tree-qr="app.showQr($event)"
      />
      <div
        class="sd-backdrop"
        :aria-hidden="hamburgerOpen && !sidebarExpanded ? 'false' : 'true'"
        @click="app.sidebar.closeMobile()"
      />
      <div class="wd-content" @pointerdown="connected && overlay !== 'settings' && app.marquee.onPointerDown($event)">
        <div class="wd-content-body">
        <SettingsPanel
          v-if="overlay === 'settings'"
          :category="settingsCategory"
          :theme="theme"
          :palette="settingsPalette"
          :active-preset-id="settingsActivePresetId"
          :opacity="settingsOpacity"
          :prefs="prefs"
          @toggle-theme="app.toggleTheme()"
          @apply-preset="app.applyPreset($event)"
          @set-color="(k, v) => app.onSetColor(k, v)"
          @set-opacity="(k, v) => app.onSetOpacity(k, v)"
          @reset-colors="app.requestResetColors()"
          @reset-all-settings="onResetAllSettings"
          @set-file-open-action="app.appPrefs.setFileOpenAction($event)"
          @set-double-click-to-open="app.appPrefs.setDoubleClickToOpen($event)"
          @set-rename-on-name-click="app.appPrefs.setRenameOnNameClick($event)"
          @set-medium-size-previews="app.appPrefs.setMediumSizePreviews($event)"
          @set-dual-pane="app.setDualPane($event)"
          @export-settings="app.exportSettings($event)"
          @import-settings="app.importSettings($event)"
        />
        <div
          v-else
          class="table-wrap"
          :class="{ 'connect-mode': !connected && !sessionRestoring }"
        >
          <div class="connect-slot" :hidden="connected || sessionRestoring">
            <div
              v-if="!connected && !sessionRestoring"
              class="connect-stage"
              data-connect-host="empty-state"
            >
              <ConnectForm
                class="connect-enter"
                surface="empty-state"
                :preset-url="presetUrl"
                :preset-user="presetUser"
                :preset-label="presetLabel"
                :preset-color="presetColor"
                :taken-colors="takenColors"
                :hide-url="hideConnectUrl"
                :heading="connectHeading"
                :busy="busy"
                :error="error"
                @connect="app.onConnect($event)"
              />
              <BrandCredit variant="stage" />
            </div>
          </div>

          <Teleport to="body">
            <div
              v-if="connectPanel?.open"
              class="connect-panel-overlay"
              data-connect-host="overlay"
              @click.self="app.closeConnectPanel()"
            >
              <div class="connect-stage">
                <ConnectForm
                  class="connect-enter"
                  surface="overlay"
                  :preset-url="presetUrl"
                  :preset-user="presetUser"
                  :preset-label="presetLabel"
                  :preset-color="presetColor"
                  :taken-colors="takenColors"
                  :hide-url="hideConnectUrl"
                  :heading="connectHeading"
                  :busy="busy"
                  :error="error"
                  cancellable
                  :submit-label="connectPanel.mode === 'edit' ? 'Save' : 'Connect'"
                  :password-placeholder="
                    connectPanel.mode === 'edit' ? t('Leave blank to keep') : ''
                  "
                  @connect="app.onConnectPanelSubmit($event)"
                  @cancel="app.closeConnectPanel()"
                />
                <BrandCredit variant="stage" />
              </div>
            </div>
          </Teleport>

          <div
            v-if="connected"
            ref="panesRef"
            class="wd-panes"
            :class="panesClass"
            :style="panesStyle"
          >
            <BrowsePane
              ref="paneARef"
              pane-id="a"
              :focused="focusedPane === 'a'"
              :path="path"
              :parent-path="listingParentPath"
              :items="items"
              :busy="busy"
              :error="error"
              :view-mode="viewMode"
              :view-size="viewSize"
              :dav-client="davClient"
              :selection-count="selectionCount"
              :selection-has-files="selectionHasFiles"
              :selection-active="selectionActive"
              :is-selected="isSelected"
              :search-active="searchActiveA"
              :search-query="searchQuery"
              :search-scope="searchScope"
              :searching="searching"
              :has-clipboard="hasClipboard"
              :archive-open="archiveOpen"
              :sort-order="sortOrder"
              :sort-dir="sortDir"
              :double-click-to-open="prefs.doubleClickToOpen"
              :rename-on-name-click="prefs.renameOnNameClick"
              :file-open-action="prefs.fileOpenAction"
              :medium-size-previews="prefs.mediumSizePreviews"
              :tag-browse-active="tagBrowseActive"
              :tag-browse-color="tagBrowseColor"
              :server-color-for="tagBrowseActive ? tagBrowseServerColorFor : null"
              :server-id="primaryServerId"
              :show-server-picker="showPaneServerPicker"
              :servers="paneServerOptions"
              :status-text="dualPane ? primaryPaneStatus : null"
              @focus="app.focusPane('a')"
              @home="app.onHome()"
              @refresh="app.onRefresh()"
              @set-view="setViewMode"
              @set-view-size="setViewSize"
              @mkdir="app.requestMkdir()"
              @mkfile="app.requestMkfile()"
              @open-upload="app.uploads.open({ expanded: true })"
              @paste="onPrimaryPaste()"
              @open-search="app.onOpenSearch()"
              @close-archive="app.closeArchive()"
              @open="app.navigate($event)"
              @set-sort="app.listingSort.setSort($event)"
              @sel-download="app.onSelDownload()"
              @sel-move="app.onSelMove()"
              @sel-copy="app.stageCopyItems(app.selection.selectedItems(app.listingItems.value), primaryServerId)"
              @sel-cut="app.stageCutItems(app.selection.selectedItems(app.listingItems.value), primaryServerId)"
              @sel-delete="app.onSelDelete()"
              @sel-select-all="app.selectAllOnPane('a')"
              @sel-clear="app.selection.clear()"
              @folder-properties="requestCurrentFolderProperties()"
              @folder-qr="requestCurrentFolderQr()"
              @download-all="onDownloadAll()"
              @update:search-query="app.search.setQuery($event)"
              @search-toggle-scope="app.search.toggleScope()"
              @search-stop="app.search.stop()"
              @search-cancel="app.search.exit()"
              @download="app.downloadItemAny($event)"
              @delete="app.dav.deleteItem($event)"
              @rename="app.requestRename($event)"
              @move="app.requestMove($event)"
              @copy="app.stageCopyItems([$event], primaryServerId)"
              @cut="app.stageCutItems([$event], primaryServerId)"
              @select="app.toggleOnPane('a', $event)"
              @browse-archive="app.requestOpenArchive($event)"
              @properties="app.requestProperties($event)"
              @edit="app.requestEdit($event)"
              @item-click="(e, item) => app.onItemClick(e, item)"
              @item-activate="(item) => app.onItemActivate(item)"
              @preview-open="(item) => app.requestOpen(item)"
              @drag-start="(e, item) => app.drag.onItemPointerDown(e, item)"
              @selection-context-menu="openSelectionMenuAt"
              @selection-ensure="(item) => (app.claimPaneSelection('a'), app.selection.selectMany([item], 'replace'))"
              @qr="(item) => app.showQr(item)"
              @surface-menu="(x, y) => onPaneSurfaceMenu('a', x, y)"
              @pick-server="onPickPaneServerA"
            >
              <template #search-empty>
                {{ searchQuery.trim() ? t('No results') : t('Type to search') }}
              </template>
              <template #tag-empty>{{ t('No results') }}</template>
            </BrowsePane>

            <div v-if="dualPane" class="wd-pane-mid">
              <div class="wd-pane-mid-top">
                <button
                  ref="midMenuBtnRef"
                  type="button"
                  class="wd-pane-mid-btn wd-pane-mid-eq"
                  :class="{ active: midMenuOpen || pathSync }"
                  :aria-label="t('Equalize pane paths')"
                  :title="t('Equalize pane paths')"
                  :aria-expanded="midMenuOpen"
                  aria-haspopup="menu"
                  @click="toggleMidMenu"
                >
                  <span class="wd-pane-mid-sym" aria-hidden="true">=</span>
                </button>
              </div>
              <div class="wd-pane-mid-center">
                <button
                  v-if="dualSideBySide && paneCollapsed === 'none'"
                  type="button"
                  class="wd-pane-mid-grip"
                  :aria-label="t('Resize panes')"
                  :title="t('Resize panes')"
                  @pointerdown="onPaneResizeStart"
                >
                  <span class="wd-pane-mid-grip-bar" aria-hidden="true" />
                </button>
              </div>
              <div class="wd-pane-mid-bottom">
                <button
                  v-if="!dualSideBySide || paneCollapsed !== 'a'"
                  type="button"
                  class="wd-pane-mid-btn wd-pane-mid-collapse"
                  :class="{ active: !dualSideBySide && focusedPane === 'a' }"
                  :aria-label="
                    !dualSideBySide
                      ? t('Show left pane')
                      : paneCollapsed === 'b'
                        ? t('Show right pane')
                        : t('Hide left pane')
                  "
                  :title="
                    !dualSideBySide
                      ? t('Show left pane')
                      : paneCollapsed === 'b'
                        ? t('Show right pane')
                        : t('Hide left pane')
                  "
                  @click="onMidLeftClick"
                >
                  <span class="wd-pane-mid-sym" aria-hidden="true">&lt;</span>
                </button>
                <button
                  v-if="!dualSideBySide || paneCollapsed !== 'b'"
                  type="button"
                  class="wd-pane-mid-btn wd-pane-mid-collapse"
                  :class="{ active: !dualSideBySide && focusedPane === 'b' }"
                  :aria-label="
                    !dualSideBySide
                      ? t('Show right pane')
                      : paneCollapsed === 'a'
                        ? t('Show left pane')
                        : t('Hide right pane')
                  "
                  :title="
                    !dualSideBySide
                      ? t('Show right pane')
                      : paneCollapsed === 'a'
                        ? t('Show left pane')
                        : t('Hide right pane')
                  "
                  @click="onMidRightClick"
                >
                  <span class="wd-pane-mid-sym" aria-hidden="true">&gt;</span>
                </button>
              </div>
            </div>

            <Teleport to="body">
              <div
                v-if="midMenuOpen"
                ref="midMenuEl"
                class="inline-menu open wd-pane-mid-menu"
                :data-i18n="locale"
                :style="{ position: 'fixed', top: `${midMenuPos.top}px`, left: `${midMenuPos.left}px` }"
                role="menu"
              >
                <ul>
                  <li class="menu-toolbar" role="none">
                    <div class="menu-toolbar-inner">
                      <button
                        type="button"
                        class="menu-toolbar-btn"
                        data-icon="chevron-left"
                        :aria-label="t('Set left pane to right path')"
                        :title="t('Set left pane to right path')"
                        @click="onMidEqualizeLeft"
                      />
                      <button
                        type="button"
                        class="menu-toolbar-btn"
                        data-icon="chevron-right"
                        :aria-label="t('Set right pane to left path')"
                        :title="t('Set right pane to left path')"
                        @click="onMidEqualizeRight"
                      />
                    </div>
                  </li>
                  <li class="menu-separator" role="separator" />
                  <li
                    data-icon="link"
                    role="menuitemcheckbox"
                    :aria-checked="pathSync"
                    :class="{ checked: pathSync }"
                    :title="t('Keep both panes on the same folder when you navigate.')"
                    @click="onMidTogglePathSync"
                  >
                    {{ t('Sync paths') }}
                  </li>
                </ul>
              </div>
            </Teleport>

            <BrowsePane
              v-if="dualPane"
              ref="paneBRef"
              pane-id="b"
              :focused="focusedPane === 'b'"
              :path="secondaryPath"
              :parent-path="secondaryParentPath"
              :items="secondaryItems"
              :busy="secondaryBusy"
              :error="secondaryError"
              :view-mode="viewModeB"
              :view-size="viewSizeB"
              :dav-client="app.secondaryClient.value ?? davClient"
              :selection-count="secondarySelectionCount"
              :selection-has-files="secondarySelectionHasFiles"
              :selection-active="secondarySelectionActive"
              :is-selected="app.secondarySelection.isSelected"
              :search-active="searchActiveB"
              :search-query="searchQuery"
              :search-scope="searchScope"
              :searching="searching"
              :has-clipboard="hasClipboard"
              :sort-order="sortOrder"
              :sort-dir="sortDir"
              :double-click-to-open="prefs.doubleClickToOpen"
              :rename-on-name-click="prefs.renameOnNameClick"
              :file-open-action="prefs.fileOpenAction"
              :medium-size-previews="prefs.mediumSizePreviews"
              :tag-browse-active="tagBrowseMirrored"
              :tag-browse-color="tagBrowseMirrored ? tagBrowseColor : null"
              :server-color-for="tagBrowseMirrored ? tagBrowseServerColorFor : null"
              :server-id="secondaryServerId"
              :show-server-picker="showPaneServerPicker"
              :servers="paneServerOptions"
              :status-text="secondaryPaneStatus"
              @focus="app.focusPane('b')"
              @home="app.onHome()"
              @refresh="app.onRefresh()"
              @set-view="setViewModeB"
              @set-view-size="setViewSizeB"
              @mkdir="app.requestMkdir()"
              @mkfile="app.requestMkfile()"
              @open-upload="app.uploads.open({ expanded: true })"
              @paste="onSecondaryPaste()"
              @open-search="app.onOpenSearch()"
              @open="(p) => (app.focusPane('b'), app.navigate(p))"
              @set-sort="app.listingSort.setSort($event)"
              @sel-download="app.onSecondarySelDownload()"
              @sel-move="app.onSecondarySelMove()"
              @sel-copy="app.stageCopyItems(app.secondarySelection.selectedItems(app.secondaryListingItems.value), secondaryServerId)"
              @sel-cut="app.stageCutItems(app.secondarySelection.selectedItems(app.secondaryListingItems.value), secondaryServerId)"
              @sel-delete="app.onSecondarySelDelete()"
              @sel-select-all="app.selectAllOnPane('b')"
              @sel-clear="app.secondarySelection.clear()"
              @folder-properties="requestCurrentFolderProperties()"
              @folder-qr="requestCurrentFolderQr()"
              @download-all="onSecondaryDownloadAll()"
              @update:search-query="app.search.setQuery($event)"
              @search-toggle-scope="app.search.toggleScope()"
              @search-stop="app.search.stop()"
              @search-cancel="app.search.exit()"
              @download="app.downloadItemAny($event)"
              @delete="onSecondaryDelete($event)"
              @rename="app.requestRename($event)"
              @move="app.requestMove($event)"
              @copy="app.stageCopyItems([$event], secondaryServerId)"
              @cut="app.stageCutItems([$event], secondaryServerId)"
              @select="app.toggleOnPane('b', $event)"
              @browse-archive="app.requestOpenArchive($event)"
              @properties="app.requestProperties($event)"
              @edit="app.requestEdit($event)"
              @item-click="(e, item) => app.onSecondaryItemClick(e, item)"
              @item-activate="(item) => app.onSecondaryItemActivate(item)"
              @preview-open="(item) => app.requestOpen(item)"
              @drag-start="(e, item) => app.drag.onItemPointerDown(e, item)"
              @selection-context-menu="openSelectionMenuAt"
              @selection-ensure="(item) => (app.claimPaneSelection('b'), app.secondarySelection.selectMany([item], 'replace'))"
              @qr="(item) => app.showQr(item)"
              @surface-menu="(x, y) => onPaneSurfaceMenu('b', x, y)"
              @pick-server="onPickPaneServerB"
            >
              <template #search-empty>
                {{ searchQuery.trim() ? t('No results') : t('Type to search') }}
              </template>
              <template #tag-empty>{{ t('No results') }}</template>
            </BrowsePane>
          </div>
        </div>
        </div>
        <TransferDock
          :upload-visible="uploads.visible"
          :download-visible="downloads.visible"
          :upload-rows="uploads.rows"
          :download-rows="downloads.rows"
          :upload-canceling="uploads.canceling"
          :download-canceling="downloads.canceling"
          :show-upload-picker="uploads.visible && !osDropHover"
          :os-drop-hover="!!osDropHover"
          :expand-request="uploads.expandRequest ?? 0"
          @close="(app.uploads.close(), app.downloads.close())"
          @cancel-all="(app.uploads.cancel(), app.downloads.cancel())"
          @clear-finished="(app.uploads.clearFinished(), app.downloads.clearFinished())"
          @pick-files="app.onUploadPickFiles()"
          @pick-folder="app.onUploadPickFolder()"
          @cancel-one="($event.kind === 'upload' ? app.uploads.cancelOne($event.id) : app.downloads.cancelOne($event.id))"
          @remove-one="($event.kind === 'upload' ? app.uploads.removeOne($event.id) : app.downloads.removeOne($event.id))"
          @retry="($event.kind === 'upload' ? void app.uploads.retry($event.id) : app.downloads.retry($event.id))"
          @show-error="($event.error && app.toast.error($event.error))"
        />
      </div>
    </div>
    <div class="folder-loader" :hidden="!anyBusy">
      <div class="loader" />
    </div>

    <SelectionMenu
      ref="selMenuRef"
      :has-files="focusedPane === 'b' ? secondarySelectionHasFiles : selectionHasFiles"
      @download="focusedPane === 'b' ? app.onSecondarySelDownload() : app.onSelDownload()"
      @copy="
        focusedPane === 'b'
          ? app.stageCopyItems(app.secondarySelection.selectedItems(app.secondaryListingItems.value), secondaryServerId)
          : app.stageCopyItems(app.selection.selectedItems(app.listingItems.value), primaryServerId)
      "
      @cut="
        focusedPane === 'b'
          ? app.stageCutItems(app.secondarySelection.selectedItems(app.secondaryListingItems.value), secondaryServerId)
          : app.stageCutItems(app.selection.selectedItems(app.listingItems.value), primaryServerId)
      "
      @move="focusedPane === 'b' ? app.onSecondarySelMove() : app.onSelMove()"
      @delete="focusedPane === 'b' ? app.onSecondarySelDelete() : app.onSelDelete()"
      @select-all="
        focusedPane === 'b' ? app.selectAllOnPane('b') : app.selectAllOnPane('a')
      "
      @clear="focusedPane === 'b' ? app.secondarySelection.clear() : app.selection.clear()"
    />

    <QrDialog
      :open="!!qrOpen"
      :url="qrUrl || ''"
      :filename="qrFilename || ''"
      @close="app.closeQr()"
    />

    <Teleport to="body">
      <div
        v-if="resizeTip"
        class="wd-pane-resize-tip"
        :style="{
          left: `${resizeTip.x}px`,
          top: `${resizeTip.y}px`,
        }"
      >
        {{ resizeTip.left }}% · {{ resizeTip.right }}%
      </div>
    </Teleport>

    <ShellOverlays
      :path="relocateStartPath"
      :items="items"
      :dav-client="davClient"
      :relocate="relocate"
      :transfer-plan="transferPlan"
      :folder-props="folderProps"
      :text-editor="textEditor"
      :preview="preview"
      :preview-blob-loader="previewBlobLoader"
      :prompt="prompt"
      :confirm="confirm"
      :action="action"
      :toast-message="toastMessage"
      :toast-kind="toastKind"
      :toast-visible="toastVisible"
      :toast-id="toastId"
      :theme="theme"
      :marquee-rect="marqueeRect"
      :drag-active="dragActive"
      :drag-entries="dragEntries"
      :drag-pointer="dragPointer"
      :drop-target="dropTarget"
      :drop-invalid="dropInvalid"
      :uploads="uploads"
      :downloads="downloads"
      @relocate-cancel="app.relocateCancel()"
      @relocate-apply="app.relocateApply($event)"
      @transfer-plan-cancel="app.transferPlanCancel()"
      @transfer-plan-apply="app.transferPlanApply($event)"
      @properties-close="app.closeProperties()"
      @properties-navigate="app.requestProperties($event)"
      @editor-close="app.onEditorClose()"
      @editor-save="onEditorSave()"
      @editor-reload="onEditorReload()"
      @editor-compare="onEditorCompare()"
      @editor-conflict-cancel="onEditorConflictCancel()"
      @editor-conflict-overwrite="onEditorConflictOverwrite()"
      @editor-conflict-server="onEditorConflictServer()"
      @update:editor-text="app.textEditor.setText($event)"
      @preview-close="app.preview.close()"
      @preview-download="app.downloadItemAny($event)"
      @preview-open-local="app.openPreviewLocal($event)"
      @preview-navigate="app.onPreviewNavigate($event)"
      @preview-edit="(app.preview.close(), app.requestEdit($event))"
      @preview-delete="onPreviewDelete($event)"
      @preview-rename="(app.preview.close(), app.requestRename($event))"
      @preview-move="(app.preview.close(), app.requestMove($event))"
      @preview-copy="app.stageCopyItems([$event])"
      @preview-cut="app.stageCutItems([$event])"
      @preview-properties="(app.preview.close(), app.requestProperties($event))"
      @preview-qr="app.showQr($event)"
      @prompt-cancel="app.dialogs.answerPrompt(null)"
      @prompt-submit="app.dialogs.answerPrompt($event)"
      @confirm-cancel="app.dialogs.answerConfirm(false)"
      @confirm-ok="app.dialogs.answerConfirm(true)"
      @action-cancel="app.dialogs.answerAction(null)"
      @action-pick="app.dialogs.answerAction($event)"
      @toast-close="app.toast.hide()"
    />
  </main>
</template>
