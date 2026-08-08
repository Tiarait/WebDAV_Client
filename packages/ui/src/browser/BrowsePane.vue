<script setup lang="ts">
import { ref } from 'vue';
import type { DavClient, DavResource } from '@webdav-client/core';
import type { FileOpenAction } from '../composables/useAppPrefs.js';
import type { SortDir, SortOrder } from '../composables/useListingSort.js';
import type { SearchScope } from '../composables/useSearch.js';
import type { ViewMode, ViewSize } from './viewMode.js';
import Listing from './Listing.vue';
import Toolbar from './Toolbar.vue';

defineProps<{
  paneId: 'a' | 'b';
  focused: boolean;
  path: string;
  parentPath: string | null;
  items: DavResource[];
  busy: boolean;
  error: string | null;
  viewMode: ViewMode;
  viewSize: ViewSize;
  davClient: DavClient | null;
  selectionCount: number;
  selectionHasFiles: boolean;
  selectionActive: boolean;
  isSelected: (item: DavResource) => boolean;
  searchActive?: boolean;
  searchQuery?: string;
  searchScope?: SearchScope;
  searching?: boolean;
  hasClipboard: boolean;
  archiveOpen?: boolean;
  sortOrder: SortOrder;
  sortDir: SortDir;
  doubleClickToOpen: boolean;
  renameOnNameClick: boolean;
  fileOpenAction: FileOpenAction;
  mediumSizePreviews: boolean;
  /** Show parent-folder “Back” row in the listing. */
  showListingBack?: boolean;
  tagBrowseActive?: boolean;
  tagBrowseColor?: string | null;
  serverColorFor?: ((item: DavResource) => string | null) | null;
  serverId?: string | null;
  /** Dual-pane: show cloud button to pick this pane’s server. */
  showServerPicker?: boolean;
  servers?: { id: string; label: string; color?: string | null }[];
  /** Dual-pane footer strip (files / folders / size). */
  statusText?: string | null;
  /** Server can stream folders as ZIP. */
  canFolderZip?: boolean;
  canGoBack?: boolean;
  canGoForward?: boolean;
}>();

const emit = defineEmits<{
  focus: [];
  home: [];
  back: [];
  forward: [];
  refresh: [];
  setView: [mode: ViewMode];
  setViewSize: [size: ViewSize];
  mkdir: [];
  mkfile: [];
  openUpload: [];
  paste: [];
  openSearch: [];
  closeArchive: [];
  open: [path: string];
  setSort: [order: SortOrder];
  selDownload: [];
  selMove: [];
  selCopy: [];
  selCut: [];
  selDelete: [];
  selSelectAll: [];
  selClear: [];
  selProperties: [];
  folderProperties: [];
  folderQr: [];
  downloadAll: [];
  'update:searchQuery': [q: string];
  searchToggleScope: [];
  searchStop: [];
  searchCancel: [];
  download: [item: DavResource];
  delete: [item: DavResource];
  rename: [item: DavResource];
  move: [item: DavResource];
  copy: [item: DavResource];
  cut: [item: DavResource];
  select: [item: DavResource];
  browseArchive: [item: DavResource];
  properties: [item: DavResource];
  edit: [item: DavResource];
  itemClick: [e: MouseEvent, item: DavResource];
  itemActivate: [item: DavResource];
  previewOpen: [item: DavResource];
  openExternal: [item: DavResource];
  dragStart: [e: PointerEvent, item: DavResource];
  selectionContextMenu: [x: number, y: number];
  selectionEnsure: [item: DavResource];
  qr: [item: DavResource];
  surfaceMenu: [x: number, y: number];
  pickServer: [id: string];
}>();

const toolbarRef = ref<{ openMoreAt: (x: number, y: number) => void } | null>(null);

defineExpose({
  openMoreAt: (x: number, y: number) => toolbarRef.value?.openMoreAt(x, y),
});

function onSurfaceContextMenu(e: MouseEvent) {
  emit('focus');
  const target = e.target as HTMLElement;
  if (
    target.closest(
      '.inline-menu, .wd-toolbar, .item-menu, .file-row, .file-card, button, input, select, textarea, label, a',
    )
  ) {
    return;
  }
  e.preventDefault();
  emit('surfaceMenu', e.clientX, e.clientY);
}
</script>

<template>
  <div
    class="wd-pane"
    :class="{ focused }"
    :data-pane="paneId"
    :data-pane-path="tagBrowseActive ? undefined : path"
    :data-tag-browse="tagBrowseActive ? 'true' : undefined"
    :data-pane-server="serverId || undefined"
    @pointerdown="emit('focus')"
    @contextmenu="onSurfaceContextMenu"
  >
    <Toolbar
      ref="toolbarRef"
      :path="path"
      :busy="busy"
      :view-mode="viewMode"
      :view-size="viewSize"
      :selection-count="selectionCount"
      :selection-has-files="selectionHasFiles"
      :selection-active="selectionActive"
      :search-active="!!searchActive"
      :search-query="searchQuery || ''"
      :search-scope="searchScope || 'current'"
      :searching="!!searching"
      :has-clipboard="hasClipboard"
      :archive-open="!!archiveOpen"
      :sort-order="sortOrder"
      :sort-dir="sortDir"
      :show-server-picker="!!showServerPicker"
      :servers="servers"
      :server-id="serverId"
      :can-go-back="!!canGoBack"
      :can-go-forward="!!canGoForward"
      @home="emit('home')"
      @back="emit('back')"
      @forward="emit('forward')"
      @refresh="emit('refresh')"
      @set-view="emit('setView', $event)"
      @set-view-size="emit('setViewSize', $event)"
      @mkdir="emit('mkdir')"
      @mkfile="emit('mkfile')"
      @open-upload="emit('openUpload')"
      @paste="emit('paste')"
      @open-search="emit('openSearch')"
      @close-archive="emit('closeArchive')"
      @open="emit('open', $event)"
      @set-sort="emit('setSort', $event)"
      @sel-download="emit('selDownload')"
      @sel-move="emit('selMove')"
      @sel-copy="emit('selCopy')"
      @sel-cut="emit('selCut')"
      @sel-delete="emit('selDelete')"
      @sel-select-all="emit('selSelectAll')"
      @sel-clear="emit('selClear')"
      @sel-properties="emit('selProperties')"
      @folder-properties="emit('folderProperties')"
      @folder-qr="emit('folderQr')"
      @download-all="emit('downloadAll')"
      @update:search-query="emit('update:searchQuery', $event)"
      @search-toggle-scope="emit('searchToggleScope')"
      @search-stop="emit('searchStop')"
      @search-cancel="emit('searchCancel')"
      @pick-server="emit('pickServer', $event)"
    />

    <div
      class="list-container"
      :class="{
        'nav-pending': busy,
        'search-active': searchActive || tagBrowseActive,
      }"
    >
      <div v-if="error" class="search-empty" style="padding: 12px">{{ error }}</div>
      <div
        v-else-if="searchActive && !items.length && !searching"
        class="search-empty"
      >
        <slot name="search-empty" />
      </div>
      <div
        v-else-if="tagBrowseActive && !items.length && !busy"
        class="search-empty"
      >
        <slot name="tag-empty" />
      </div>
      <Listing
        v-else
        :items="items"
        :parent-path="parentPath"
        :busy="busy"
        :view-mode="viewMode"
        :view-size="viewSize"
        :dav-client="davClient"
        :selection-active="selectionActive"
        :is-selected="isSelected"
        :archive-open="!!archiveOpen"
        :double-click-to-open="doubleClickToOpen"
        :rename-on-name-click="renameOnNameClick"
        :file-open-action="fileOpenAction"
        :medium-size-previews="mediumSizePreviews"
        :show-listing-back="showListingBack !== false"
        :tag-color-override="tagBrowseActive ? (tagBrowseColor ?? null) : null"
        :server-color-for="tagBrowseActive ? (serverColorFor ?? null) : null"
        :can-folder-zip="!!canFolderZip"
        @open="emit('open', $event)"
        @download="emit('download', $event)"
        @delete="emit('delete', $event)"
        @rename="emit('rename', $event)"
        @move="emit('move', $event)"
        @copy="emit('copy', $event)"
        @cut="emit('cut', $event)"
        @select="emit('select', $event)"
        @browse-archive="emit('browseArchive', $event)"
        @properties="emit('properties', $event)"
        @edit="emit('edit', $event)"
        @item-click="(e, item) => emit('itemClick', e, item)"
        @item-activate="emit('itemActivate', $event)"
        @preview-open="emit('previewOpen', $event)"
        @open-external="emit('openExternal', $event)"
        @drag-start="(e, item) => emit('dragStart', e, item)"
        @selection-context-menu="(x, y) => emit('selectionContextMenu', x, y)"
        @selection-ensure="emit('selectionEnsure', $event)"
        @qr="emit('qr', $event)"
      />
    </div>
    <div v-if="statusText" class="wd-pane-status" :title="statusText">
      <span class="wd-pane-status-text">{{ statusText }}</span>
    </div>
  </div>
</template>
