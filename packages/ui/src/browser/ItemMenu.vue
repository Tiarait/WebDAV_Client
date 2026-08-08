<script setup lang="ts">
import { computed, inject, nextTick, onUnmounted, ref, watch } from 'vue';
import type { DavResource } from '@webdav-client/core';
import { isBrowsableArchive } from '../archive/formatDetect.js';
import { canMethod } from '../dav/capabilities.js';
import { isEditableFile } from '../editor/editable.js';
import { t, useI18n } from '../i18n/index.js';
import { itemTagsKey, pinsKey } from '../composables/metaKeys.js';
import {
  TAG_PALETTE,
  type TagColor,
} from '../composables/useItemTags.js';
import { bindOutsideDismiss } from './dismissOutside.js';
import { measureMenu, placeAroundAnchor, placeAtPointer } from './menuPosition.js';

const { locale } = useI18n();
const pins = inject(pinsKey, null);
const itemTags = inject(itemTagsKey, null);

const openExternalLabel = computed(() => t('Open in browser'));

const props = defineProps<{
  item: DavResource;
  selected?: boolean;
  /** Items inside an open archive support only preview/download (no mutations). */
  readOnly?: boolean;
  /** Hide the ⋮ button (context menu via openAt only). */
  hideTrigger?: boolean;
  /** Server supports GET folder as ZIP — show Download on directories. */
  canFolderZip?: boolean;
}>();

const emit = defineEmits<{
  open: [item: DavResource];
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
  qr: [item: DavResource];
}>();

const browsable = () => !props.item.isDir && isBrowsableArchive(props.item.name);
const editable = computed(
  () =>
    !props.item.isDir &&
    isEditableFile(props.item.name, props.item.mime) &&
    canMethod('PUT'),
);
const canRename = computed(() => !props.readOnly && canMethod('MOVE'));
const canCopy = computed(() => !props.readOnly && canMethod('COPY'));
const canCut = computed(() => !props.readOnly && canMethod('MOVE'));
const canDelete = computed(() => !props.readOnly && canMethod('DELETE'));
const canMove = computed(() => !props.readOnly && canMethod('MOVE'));
const hasToolbar = computed(
  () =>
    !props.item.isDir ||
    !!props.canFolderZip ||
    canRename.value ||
    canCopy.value ||
    canCut.value ||
    canDelete.value,
);

const pinned = computed(
  () => !!pins && props.item.isDir && !props.readOnly && pins.isPinned(props.item.path),
);
const showPin = computed(() => !!pins && props.item.isDir && !props.readOnly);
const currentTag = computed(() =>
  itemTags && !props.readOnly ? itemTags.get(props.item.path) : null,
);
const showTags = computed(() => !!itemTags && !props.readOnly);

function onTogglePin() {
  pins?.toggle(props.item.path, props.item.name);
}

function onSetTag(color: TagColor | null) {
  itemTags?.set(props.item.path, color);
}

const open = ref(false);
const btnRef = ref<HTMLElement | null>(null);
const menuEl = ref<HTMLElement | null>(null);
const pos = ref({ top: 0, left: 0 });
const explicitPos = ref<{ x: number; y: number } | null>(null);
let unbindOutside: (() => void) | null = null;

function hostRow(): Element | null {
  return (
    btnRef.value?.closest('.file-row, .file-card, .wd-tree-item-btn') ?? null
  );
}

function setMenuActive(on: boolean) {
  hostRow()?.classList.toggle('menu-active', on);
}

function closeSelf() {
  open.value = false;
}

watch(open, async (isOpen) => {
  unbindOutside?.();
  unbindOutside = null;
  if (!isOpen) {
    setMenuActive(false);
    document.body.classList.remove('menu');
    window.removeEventListener('wd-close-popovers', closeSelf);
    return;
  }
  await nextTick();
  const { width, height } = measureMenu(menuEl.value, 188, 220);
  if (explicitPos.value) {
    pos.value = placeAtPointer(explicitPos.value.x, explicitPos.value.y, width, height);
  } else {
    const el = btnRef.value;
    if (el) {
      pos.value = placeAroundAnchor(el.getBoundingClientRect(), width, height);
    }
  }
  setMenuActive(true);
  document.body.classList.add('menu');
  window.addEventListener('wd-close-popovers', closeSelf);
  unbindOutside = bindOutsideDismiss(
    (t) => !!(t as HTMLElement | null)?.closest?.('.inline-menu'),
    () => {
      open.value = false;
    },
  );
});

onUnmounted(() => {
  unbindOutside?.();
  window.removeEventListener('wd-close-popovers', closeSelf);
  setMenuActive(false);
  document.body.classList.remove('menu');
});

/** Close other menus first, then open this one (avoids stacking ⋮ menus). */
function openMenu() {
  window.dispatchEvent(new CustomEvent('wd-close-popovers'));
  open.value = true;
}

function toggleFromButton() {
  if (open.value) {
    open.value = false;
    return;
  }
  explicitPos.value = null;
  openMenu();
}

function openAt(clientX: number, clientY: number) {
  explicitPos.value = { x: clientX, y: clientY };
  openMenu();
}

defineExpose({ openAt });

function act(fn: () => void) {
  open.value = false;
  fn();
}

function onOpenClick() {
  if (props.item.isDir) emit('open', props.item);
  else emit('previewOpen', props.item);
}
</script>

<template>
  <button
    v-if="!hideTrigger"
    ref="btnRef"
    type="button"
    class="item-menu"
    :data-i18n="locale"
    :aria-label="t('Item menu')"
    @click.stop.prevent="toggleFromButton"
    @mousedown.stop
  >
    ⋮
  </button>
  <span v-else ref="btnRef" class="item-menu-anchor" hidden aria-hidden="true" />
  <Teleport to="body">
    <div
      v-if="open"
      ref="menuEl"
      class="inline-menu open"
      :data-i18n="locale"
      :style="{ position: 'fixed', top: `${pos.top}px`, left: `${pos.left}px` }"
      role="menu"
      @mousedown.stop
    >
      <ul>
        <li v-if="hasToolbar" class="menu-toolbar">
          <div class="menu-toolbar-inner">
            <button
              v-if="!item.isDir || canFolderZip"
              type="button"
              class="menu-toolbar-btn"
              data-icon="download"
              :aria-label="item.isDir ? t('Download as ZIP') : t('Download')"
              :title="item.isDir ? t('Download as ZIP') : t('Download')"
              @click="act(() => emit('download', props.item))"
            />
            <button
              v-if="canRename"
              type="button"
              class="menu-toolbar-btn"
              data-icon="rename"
              :aria-label="t('Rename')"
              :title="t('Rename')"
              @click="act(() => emit('rename', props.item))"
            />
            <button
              v-if="canCopy"
              type="button"
              class="menu-toolbar-btn"
              data-icon="copy"
              :aria-label="t('Copy')"
              :title="t('Copy')"
              @click="act(() => emit('copy', props.item))"
            />
            <button
              v-if="canCut"
              type="button"
              class="menu-toolbar-btn"
              data-icon="cut"
              :aria-label="t('Cut')"
              :title="t('Cut')"
              @click="act(() => emit('cut', props.item))"
            />
            <button
              v-if="canDelete"
              type="button"
              class="menu-toolbar-btn"
              data-icon="delete"
              :aria-label="t('Delete')"
              :title="t('Delete')"
              @click="act(() => emit('delete', props.item))"
            />
          </div>
        </li>
        <li v-if="hasToolbar" class="menu-separator" />

        <li data-icon="open-file" tabindex="0" @click="act(onOpenClick)">
          {{ t('Open') }}
        </li>
        <li
          v-if="!item.isDir && !readOnly"
          data-icon="open-file"
          tabindex="0"
          @click="act(() => emit('openExternal', props.item))"
        >
          {{ openExternalLabel }}
        </li>
        <li
          v-if="editable"
          data-icon="edit"
          tabindex="0"
          @click="act(() => emit('edit', props.item))"
        >
          {{ t('Edit') }}
        </li>
        <li
          v-if="browsable() && !readOnly"
          data-icon="open-file"
          tabindex="0"
          @click="act(() => emit('browseArchive', props.item))"
        >
          {{ t('Browse archive') }}
        </li>
        <li
          v-if="!readOnly"
          data-icon="select"
          tabindex="0"
          @click="act(() => emit('select', props.item))"
        >
          {{ selected ? t('Unselect') : t('Select') }}
        </li>
        <li
          v-if="!readOnly"
          data-icon="qr-code"
          tabindex="0"
          @click="act(() => emit('qr', props.item))"
        >
          {{ t('QR Code') }}
        </li>
        <li
          v-if="showPin"
          data-icon="folder"
          tabindex="0"
          @click="act(onTogglePin)"
        >
          {{ pinned ? t('Unpin folder') : t('Pin folder') }}
        </li>
        <li v-if="showTags" class="menu-tags" @click.stop>
          <span class="menu-tags-label">{{ t('Tag') }}</span>
          <div class="menu-tags-swatches" role="group" :aria-label="t('Tag')">
            <button
              v-for="sw in TAG_PALETTE"
              :key="sw.id"
              type="button"
              class="menu-tag-swatch"
              :class="{ active: currentTag === sw.id }"
              :style="{ '--tag-color': sw.hex }"
              :title="t(sw.labelKey)"
              :aria-label="t(sw.labelKey)"
              @click="act(() => onSetTag(sw.id))"
            />
            <button
              type="button"
              class="menu-tag-swatch menu-tag-none"
              :class="{ active: !currentTag }"
              :title="t('None')"
              :aria-label="t('None')"
              @click="act(() => onSetTag(null))"
            />
          </div>
        </li>
        <li v-if="canMove || !readOnly" class="menu-separator" />
        <li v-if="canMove" data-icon="move" tabindex="0" @click="act(() => emit('move', props.item))">
          {{ t('Move to…') }}
        </li>
        <li
          v-if="!readOnly"
          data-icon="info"
          tabindex="0"
          @click="act(() => emit('properties', props.item))"
        >
          {{ t('Properties') }}
        </li>
      </ul>
    </div>
  </Teleport>
</template>
