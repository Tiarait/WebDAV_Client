<script setup lang="ts">
import { computed, inject } from 'vue';
import type { DavClient, DavResource } from '@webdav-client/core';
import { formatBytes, itemMetaLine } from '../format.js';
import { t, useI18n } from '../i18n/index.js';
import { changedPaths } from '../listing/etagFlags.js';
import { itemTagsKey } from '../composables/metaKeys.js';
import { tagHex } from '../composables/useItemTags.js';
import { listingGesturesSuppressed } from './dismissOutside.js';
import ItemMenu from './ItemMenu.vue';
import ListingThumb from './ListingThumb.vue';
import type { ViewMode, ViewSize } from './viewMode.js';

const { locale } = useI18n();
const itemTags = inject(itemTagsKey, null);

const props = defineProps<{
  items: DavResource[];
  parentPath: string | null;
  busy: boolean;
  viewMode: ViewMode;
  viewSize: ViewSize;
  selectionActive: boolean;
  isSelected: (item: DavResource) => boolean;
  /** Inside an open archive: rows support only preview/download (no mutations). */
  archiveOpen?: boolean;
  davClient?: DavClient | null;
  doubleClickToOpen?: boolean;
  renameOnNameClick?: boolean;
  /** When `menu`, plain click opens the item context menu instead of preview/download. */
  fileOpenAction?: 'preview' | 'download' | 'browser' | 'menu';
  /** Load image / video / audio thumbs at medium (L) size. XL always; S never. */
  mediumSizePreviews?: boolean;
  /** Show parent-folder “Back” row (default on). */
  showListingBack?: boolean;
  /** Force tag color for all rows (tag-browse mode). */
  tagColorOverride?: string | null;
  /** Server accent hex per item (tag-browse). */
  serverColorFor?: ((item: DavResource) => string | null) | null;
  /** Show Download on folders (server-side ZIP). */
  canFolderZip?: boolean;
}>();

/** Parent path for the listing Back row — null when disabled in settings. */
const listingBackPath = computed(() =>
  props.showListingBack === false ? null : props.parentPath,
);

const emit = defineEmits<{
  open: [path: string];
  previewOpen: [item: DavResource];
  openExternal: [item: DavResource];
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
  dragStart: [e: PointerEvent, item: DavResource];
  /** RMB while selection mode — open multi-select menu at pointer. */
  selectionContextMenu: [x: number, y: number];
  /** RMB on unselected row while selecting — replace selection with this item. */
  selectionEnsure: [item: DavResource];
  qr: [item: DavResource];
}>();

/** Registry of mounted ItemMenu instances, keyed by item href — used for row right-click. */
const menuRefs = new Map<string, { openAt: (x: number, y: number) => void } | null>();
function setMenuRef(href: string, el: unknown) {
  menuRefs.set(href, el as { openAt: (x: number, y: number) => void } | null);
}

let renameTimer: ReturnType<typeof setTimeout> | null = null;
let renameTarget: DavResource | null = null;

function clearRenameTimer() {
  if (renameTimer) {
    clearTimeout(renameTimer);
    renameTimer = null;
  }
  renameTarget = null;
}

function openItem(item: DavResource) {
  if (item.isDir) emit('open', item.path);
  else emit('itemActivate', item);
}

function onRowClick(e: MouseEvent, item: DavResource) {
  if (props.busy || (e.target as HTMLElement).closest('.item-menu, .inline-menu')) return;
  if (listingGesturesSuppressed()) return;

  const onName = isNameHit(e);
  if (
    props.doubleClickToOpen &&
    props.renameOnNameClick &&
    onName &&
    !props.archiveOpen &&
    !e.metaKey &&
    !e.ctrlKey &&
    !e.shiftKey &&
    props.isSelected(item)
  ) {
    clearRenameTimer();
    renameTarget = item;
    renameTimer = setTimeout(() => {
      if (renameTarget === item) emit('rename', item);
      clearRenameTimer();
    }, 320);
    // Keep selection — don't re-dispatch as a normal click.
    return;
  }

  emit('itemClick', e, item);

  if (
    !props.doubleClickToOpen &&
    props.fileOpenAction === 'menu' &&
    !item.isDir &&
    !e.metaKey &&
    !e.ctrlKey &&
    !e.shiftKey
  ) {
    menuRefs.get(item.href)?.openAt(e.clientX, e.clientY);
  }
}

/** Hit-test name label — grid selection mode sets pointer-events:none on children. */
function isNameHit(e: MouseEvent): boolean {
  const row = e.currentTarget as HTMLElement | null;
  const nameEl = row?.querySelector?.('.title a, .name') as HTMLElement | null;
  if (nameEl) {
    const r = nameEl.getBoundingClientRect();
    const { clientX: x, clientY: y } = e;
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
  }
  return !!(e.target as HTMLElement).closest?.('.title a, .name');
}

/** Native `title` tip only when the label is ellipsized (like preview sheet tips). */
function syncTruncatedTitle(e: Event, full: string) {
  const el = e.currentTarget as HTMLElement;
  const truncated =
    el.scrollWidth > el.clientWidth + 1 ||
    el.scrollHeight > el.clientHeight + 1;
  if (truncated) el.setAttribute('title', full);
  else el.removeAttribute('title');
}

function onRowDblClick(e: MouseEvent, item: DavResource) {
  if (props.busy) return;
  clearRenameTimer();
  if (!props.doubleClickToOpen) return;
  e.preventDefault();
  openItem(item);
}

function onRowEnter(item: DavResource) {
  if (props.selectionActive) return;
  openItem(item);
}

function onBackClick(e: MouseEvent) {
  if (props.busy || props.selectionActive || listingBackPath.value == null) return;
  if (props.doubleClickToOpen) {
    e.preventDefault();
    return;
  }
  emit('open', listingBackPath.value);
}

function onBackDblClick(e: MouseEvent) {
  if (props.busy || props.selectionActive || listingBackPath.value == null) return;
  if (!props.doubleClickToOpen) return;
  e.preventDefault();
  emit('open', listingBackPath.value);
}

function onBackEnter() {
  if (props.selectionActive || props.busy || listingBackPath.value == null) return;
  emit('open', listingBackPath.value);
}

function onRowContextMenu(e: MouseEvent, item: DavResource) {
  if (props.busy) return;
  e.preventDefault();
  clearRenameTimer();
  if (props.selectionActive) {
    if (!props.isSelected(item)) emit('selectionEnsure', item);
    emit('selectionContextMenu', e.clientX, e.clientY);
    return;
  }
  menuRefs.get(item.href)?.openAt(e.clientX, e.clientY);
}

function onMenuOpen(item: DavResource) {
  emit('open', item.path);
}

function onDragStart(e: PointerEvent, item: DavResource) {
  if ((e.target as HTMLElement).closest('.item-menu, .inline-menu, a')) {
    // allow drag from row chrome; links can cancel — force from row
  }
  emit('dragStart', e, item);
}

const empty = () => props.items.length === 0 && props.parentPath == null && !props.busy;

function rowSizeLabel(item: DavResource): string {
  if (item.isDir || item.size == null) return '';
  return formatBytes(item.size);
}
const isChanged = (item: DavResource) => changedPaths.value.has(item.path);

function itemTagColor(item: DavResource): string | null {
  if (props.tagColorOverride) return props.tagColorOverride;
  if (!itemTags) return null;
  void itemTags.revision.value;
  return tagHex(itemTags.get(item.path));
}

function itemServerColor(item: DavResource): string | null {
  return props.serverColorFor?.(item) ?? null;
}
const thumbsEnabled = computed(() => {
  if (props.archiveOpen || !props.davClient) return false;
  if (props.viewSize === 'XL') return true;
  if (props.viewSize === 'L') return !!props.mediumSizePreviews;
  return false;
});
</script>

<template>
  <div v-if="empty()" class="search-empty" :data-i18n="locale">{{ t('This folder is empty.') }}</div>

  <div v-else-if="viewMode === 'list'" class="file-list" :data-size="viewSize" :data-i18n="locale">
    <div
      v-if="listingBackPath != null"
      class="file-row dir back-row"
      :data-uri="listingBackPath"
      role="button"
      tabindex="0"
      @click="onBackClick"
      @dblclick="onBackDblClick"
      @keydown.enter="onBackEnter"
    >
      <ListingThumb back :view-size="viewSize" :item="{
          href: listingBackPath!,
          path: listingBackPath!,
          name: '..',
          isDir: true,
          size: null,
          mime: null,
          etag: null,
          modified: null,
          created: null,
          permissions: null,
          childCount: null,
          hasPreview: null,
          quotaAvailable: null,
          quotaUsed: null,
        }" />
      <div class="center">
        <div class="title">
          <a :href="listingBackPath!" draggable="false" @click.prevent.stop="onBackClick">
            {{ t('Back') }}
          </a>
        </div>
        <div class="meta" />
      </div>
      <div v-if="viewSize === 'S'" class="row-size" aria-hidden="true" />
      <div class="actions" />
    </div>
    <div
      v-for="item in items"
      :key="item.href"
      class="file-row wd-draggable"
      :class="[item.isDir ? 'dir' : 'file', { selected: isSelected(item) }]"
      :data-uri="item.path"
      :data-size="item.size ?? undefined"
      :data-mime="item.mime ?? undefined"
      role="button"
      tabindex="0"
      @click="onRowClick($event, item)"
      @dblclick="onRowDblClick($event, item)"
      @keydown.enter="onRowEnter(item)"
      @pointerdown="onDragStart($event, item)"
      @contextmenu="onRowContextMenu($event, item)"
    >
      <ListingThumb
        :item="item"
        :view-size="viewSize"
        :enable-preview="thumbsEnabled"
        :client="davClient"
        :tag-color="itemTagColor(item)"
        :server-color="itemServerColor(item)"
      />
      <div class="center">
        <div class="title">
          <a
            :href="item.href"
            draggable="false"
            @click.prevent.stop="onRowClick($event, item)"
            @mouseenter="syncTruncatedTitle($event, item.name)"
            @focus="syncTruncatedTitle($event, item.name)"
          >{{ item.name }}</a>
        </div>
        <div class="meta">
          {{ itemMetaLine(item) }}
          <span v-if="isChanged(item)" class="meta-changed">{{ t('Changed') }}</span>
        </div>
      </div>
      <div v-if="viewSize === 'S'" class="row-size">{{ rowSizeLabel(item) }}</div>
      <div class="actions">
        <ItemMenu
          v-if="!selectionActive"
          :ref="(el) => setMenuRef(item.href, el)"
          :item="item"
          :selected="isSelected(item)"
          :read-only="archiveOpen"
          :can-folder-zip="canFolderZip"
          @open="onMenuOpen"
          @preview-open="emit('previewOpen', $event)"
          @open-external="emit('openExternal', $event)"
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
          @qr="emit('qr', $event)"
        />
      </div>
    </div>
  </div>

  <div v-else class="file-grid" :data-size="viewSize" :data-i18n="locale">
    <div
      v-if="listingBackPath != null"
      class="file-card dir back-row"
      :data-uri="listingBackPath"
      role="button"
      tabindex="0"
      @click="onBackClick"
      @dblclick="onBackDblClick"
      @keydown.enter="onBackEnter"
    >
      <a
        class="card-link"
        :href="listingBackPath!"
        draggable="false"
        @click.prevent.stop="onBackClick"
        @dblclick.prevent.stop="onBackDblClick"
      >
        <ListingThumb back :view-size="viewSize" :item="{
            href: listingBackPath!,
            path: listingBackPath!,
            name: '..',
            isDir: true,
            size: null,
            mime: null,
            etag: null,
            modified: null,
            created: null,
            permissions: null,
            childCount: null,
            hasPreview: null,
            quotaAvailable: null,
            quotaUsed: null,
          }" />
        <div class="name">{{ t('Back') }}</div>
        <div class="meta" />
      </a>
    </div>
    <div
      v-for="item in items"
      :key="item.href"
      class="file-card wd-draggable"
      :class="[item.isDir ? 'dir' : 'file', { selected: isSelected(item) }]"
      :data-uri="item.path"
      role="button"
      tabindex="0"
      @click="onRowClick($event, item)"
      @dblclick="onRowDblClick($event, item)"
      @pointerdown="onDragStart($event, item)"
      @contextmenu="onRowContextMenu($event, item)"
    >
      <ItemMenu
        v-if="!selectionActive"
        :ref="(el) => setMenuRef(item.href, el)"
        :item="item"
        :selected="isSelected(item)"
        :read-only="archiveOpen"
        :can-folder-zip="canFolderZip"
        @open="onMenuOpen"
        @preview-open="emit('previewOpen', $event)"
        @open-external="emit('openExternal', $event)"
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
        @qr="emit('qr', $event)"
      />
      <a
        class="card-link"
        :href="item.href"
        draggable="false"
        @click.prevent.stop="onRowClick($event, item)"
      >
        <ListingThumb
          :item="item"
          :view-size="viewSize"
          :enable-preview="thumbsEnabled"
          :client="davClient"
          :tag-color="itemTagColor(item)"
          :server-color="itemServerColor(item)"
        />
        <div
          class="name"
          @mouseenter="syncTruncatedTitle($event, item.name)"
          @focus="syncTruncatedTitle($event, item.name)"
        >{{ item.name }}</div>
        <div class="meta">
          {{ itemMetaLine(item) }}
          <span v-if="isChanged(item)" class="meta-changed">{{ t('Changed') }}</span>
        </div>
      </a>
    </div>
  </div>
</template>
