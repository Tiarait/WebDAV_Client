<script setup lang="ts">
import { computed, onUnmounted, ref, toRef, watch } from 'vue';
import { joinPath, pathParent, type DavClient, type DavResource } from '@webdav-client/core';
import { canMethod } from '../dav/capabilities.js';
import { ensureDirSlash } from '../tree/types.js';
import FolderTree from './FolderTree.vue';
import { dropBlockedReason } from '../composables/useDragTransfer.js';
import { useFolderTree } from '../composables/useFolderTree.js';
import { useSheetMotion } from '../composables/useSheetMotion.js';
import { t, useI18n } from '../i18n/index.js';
import type { TreeNode } from '../tree/types.js';

const { locale } = useI18n();

const props = defineProps<{
  open: boolean;
  client: DavClient | null;
  itemName: string;
  mode: 'move' | 'copy';
  startPath: string;
  entries?: DavResource[];
}>();

const emit = defineEmits<{
  cancel: [];
  apply: [payload: { destFolder: string; mode: 'move' | 'copy' }];
}>();

const viewMode = ref<'list' | 'tree'>('list');
/** Local transfer mode — must not share the name `mode` with the prop (template shadowing). */
const transferMode = ref<'move' | 'copy'>('move');
const current = ref('/');
const folders = ref<{ name: string; path: string }[]>([]);
const listBusy = ref(false);
const listError = ref<string | null>(null);
const fullscreen = ref(false);
/** Server / session capabilities — never shadow prop names. */
const moveAllowed = computed(() => canMethod('MOVE'));
const copyAllowed = computed(() => canMethod('COPY'));
const { dialogRef, mounted, visible, closing, requestClose } = useSheetMotion({
  open: toRef(props, 'open'),
  onRequestClose: () => emit('cancel'),
});
const {
  root: pickerRoot,
  activePath: pickerActive,
  openAt: pickerOpenAt,
  setActive: pickerSetActive,
  toggleExpand: pickerToggle,
} = useFolderTree('WebDAV');

const titleLabel = computed(() =>
  transferMode.value === 'copy' ? t('Copy to…') : t('Move to…'),
);
const applyVerb = computed(() =>
  transferMode.value === 'copy' ? t('Copy') : t('Move'),
);

const blockReason = computed(() =>
  props.entries?.length
    ? dropBlockedReason(props.entries, current.value, { mode: transferMode.value })
    : null,
);

const applyDisabled = computed(() => !!blockReason.value);

function folderIntoSelf(path: string): boolean {
  if (!props.entries?.length) return false;
  const reason = dropBlockedReason(props.entries, path, { mode: transferMode.value });
  return !!reason && reason !== t('Cannot move to the same location');
}

const pathSegments = computed(() => {
  const segs: { label: string; path: string }[] = [{ label: '/', path: '/' }];
  const parts = current.value.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  let built = '/';
  for (const part of parts) {
    built = ensureDirSlash(joinPath(built, decodeURIComponent(part)));
    segs.push({ label: decodeURIComponent(part), path: built });
  }
  return segs;
});

const parentPath = computed(() => pathParent(current.value));

async function loadList(path: string) {
  if (!props.client) return;
  listBusy.value = true;
  listError.value = null;
  try {
    const listing = await props.client.list(path, 1);
    current.value = ensureDirSlash(listing.path);
    folders.value = listing.items
      .filter((i: DavResource) => i.isDir)
      .map((i) => ({ name: i.name, path: ensureDirSlash(i.path) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (e) {
    listError.value = e instanceof Error ? e.message : String(e);
    folders.value = [];
  } finally {
    listBusy.value = false;
  }
}

async function setLocation(path: string) {
  const next = ensureDirSlash(path);
  current.value = next;
  if (viewMode.value === 'list') await loadList(next);
  if (props.client) {
    pickerSetActive(next);
    if (viewMode.value === 'tree') await pickerOpenAt(props.client, next);
  }
}

watch(
  () => props.open,
  async (open) => {
    if (!open || !props.client) return;
    viewMode.value = 'list';
    fullscreen.value = false;
    transferMode.value =
      props.mode === 'copy'
        ? copyAllowed.value
          ? 'copy'
          : 'move'
        : moveAllowed.value
          ? 'move'
          : 'copy';
    const start = ensureDirSlash(props.startPath || '/');
    current.value = start;
    await loadList(start);
  },
);

function setTransferMode(next: 'move' | 'copy') {
  if (next === 'move' && !moveAllowed.value) return;
  if (next === 'copy' && !copyAllowed.value) return;
  transferMode.value = next;
}

watch(mounted, (on) => {
  if (!on || !dialogRef.value) return;
  const v = parseInt(localStorage.getItem('wd_move_sheet_height') || '', 10);
  if (v >= 280 && v <= window.innerHeight * 0.92) {
    dialogRef.value.style.setProperty('--move-sheet-height', `${v}px`);
  }
});

async function toggleView() {
  viewMode.value = viewMode.value === 'list' ? 'tree' : 'list';
  if (viewMode.value === 'tree' && props.client) {
    await pickerOpenAt(props.client, current.value);
  } else {
    await loadList(current.value);
  }
}

function onTreeOpen(path: string) {
  current.value = ensureDirSlash(path);
  pickerSetActive(path);
}

async function onTreeToggle(node: TreeNode) {
  if (!props.client) return;
  await pickerToggle(props.client, node);
}

function onApply() {
  if (applyDisabled.value) return;
  emit('apply', {
    destFolder: ensureDirSlash(current.value),
    mode: transferMode.value,
  });
}

function onKey(e: KeyboardEvent) {
  if (props.open && e.key === 'Escape') void requestClose();
}

watch(
  () => props.open,
  (open) => {
    if (open) window.addEventListener('keydown', onKey);
    else window.removeEventListener('keydown', onKey);
  },
);

onUnmounted(() => window.removeEventListener('keydown', onKey));

function wireResize(e: PointerEvent) {
  const dialog = dialogRef.value;
  const handle = e.currentTarget as HTMLElement;
  if (!dialog || fullscreen.value) return;
  e.preventDefault();
  handle.setPointerCapture(e.pointerId);
  const startY = e.clientY;
  const startH = dialog.getBoundingClientRect().height;
  const onMove = (ev: PointerEvent) => {
    const next = Math.min(window.innerHeight * 0.92, Math.max(280, startH + (startY - ev.clientY)));
    dialog.style.setProperty('--move-sheet-height', `${next}px`);
  };
  const onUp = () => {
    handle.releasePointerCapture(e.pointerId);
    handle.removeEventListener('pointermove', onMove);
    handle.removeEventListener('pointerup', onUp);
    const h = parseInt(dialog.style.getPropertyValue('--move-sheet-height'), 10);
    if (h) localStorage.setItem('wd_move_sheet_height', String(h));
  };
  handle.addEventListener('pointermove', onMove);
  handle.addEventListener('pointerup', onUp);
}
</script>

<template>
  <dialog
    v-if="mounted"
    ref="dialogRef"
    class="move-sheet"
    :class="{
      'move-sheet-visible': visible && !closing,
      'move-sheet-closing': closing,
      'move-sheet-fullscreen': fullscreen,
    }"
    :data-i18n="locale"
    open
  >
    <div class="move-sheet-shell" @click.stop>
      <div
        class="move-sheet-resize-handle preview-resize-handle"
        role="separator"
        :aria-label="t('Resize height')"
        @pointerdown="wireResize"
      />
      <header class="move-sheet-header">
        <div class="move-sheet-header-left">
          <button
            type="button"
            class="preview-header-btn move-sheet-close"
            :aria-label="t('Close')"
            @click="requestClose"
          >
            <span class="icon md" data-icon="close" aria-hidden="true" />
          </button>
        </div>
        <div class="move-sheet-header-center">
          <h2 class="move-sheet-title" :title="itemName">{{ itemName }}</h2>
          <span class="move-sheet-item-name">{{ titleLabel }}</span>
        </div>
        <div class="move-sheet-header-actions">
          <button
            type="button"
            class="preview-header-btn move-sheet-view-toggle"
            :aria-label="viewMode === 'list' ? t('Folders') : t('List')"
            @click="toggleView"
          >
            <span
              class="icon md move-sheet-view-icon"
              :data-icon="viewMode === 'tree' ? 'picker-list' : 'picker-tree'"
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            class="preview-header-btn"
            :aria-label="fullscreen ? t('Exit fullscreen') : t('Fullscreen')"
            @click="fullscreen = !fullscreen"
          >
            <span
              class="icon md move-sheet-fullscreen-icon"
              :data-icon="fullscreen ? 'collapse' : 'expand'"
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            class="preview-header-btn editor-save-btn move-sheet-apply"
            :aria-label="applyVerb"
            :title="blockReason || applyVerb"
            :disabled="applyDisabled"
            @click="onApply"
          >
            <span class="icon md" data-icon="check" aria-hidden="true" />
          </button>
        </div>
      </header>
      <nav
        class="move-sheet-path"
        :class="{ 'move-sheet-path-blocked': !!blockReason }"
        :aria-label="t('Path')"
      >
        <template v-for="(seg, i) in pathSegments" :key="seg.path">
          <span v-if="i > 0" class="move-path-sep" aria-hidden="true">/</span>
          <span
            v-if="i === pathSegments.length - 1"
            class="move-path-seg active"
            aria-current="location"
          >
            {{ seg.label }}
          </span>
          <button
            v-else
            type="button"
            class="move-path-seg"
            @click="setLocation(seg.path)"
          >
            {{ seg.label }}
          </button>
        </template>
      </nav>
      <div class="transfer-sheet-segment move-sheet-segment" role="group" :aria-label="t('Move or copy')">
        <div
          class="transfer-sheet-segment-track"
          :class="{ 'is-copy': transferMode === 'copy' }"
        >
          <span class="transfer-sheet-segment-pill" aria-hidden="true" />
          <button
            type="button"
            class="transfer-sheet-segment-btn"
            :class="{ 'is-active': transferMode === 'move' }"
            data-mode="move"
            :disabled="!moveAllowed"
            :aria-pressed="transferMode === 'move' ? 'true' : 'false'"
            @click="setTransferMode('move')"
          >{{ t('Move') }}</button>
          <button
            type="button"
            class="transfer-sheet-segment-btn"
            :class="{ 'is-active': transferMode === 'copy' }"
            data-mode="copy"
            :disabled="!copyAllowed"
            :aria-pressed="transferMode === 'copy' ? 'true' : 'false'"
            @click="setTransferMode('copy')"
          >{{ t('Copy') }}</button>
        </div>
      </div>
      <p v-if="blockReason" class="move-sheet-block-hint" role="status">{{ blockReason }}</p>
      <div class="move-sheet-body">
        <ul
          v-show="viewMode === 'list'"
          class="move-sheet-list"
          :class="{ 'move-sheet-pending': listBusy }"
          role="listbox"
          :aria-label="t('Folders')"
        >
          <li v-if="listError" class="move-sheet-status move-sheet-error">{{ listError }}</li>
          <li v-else-if="listBusy && !folders.length" class="move-sheet-status">
            <span class="icon sm" data-icon="refresh" aria-hidden="true" />
            <span>{{ t('Loading…') }}</span>
          </li>
          <template v-else>
            <li v-if="parentPath" role="option">
              <button
                type="button"
                class="move-sheet-row move-sheet-back"
                @click="setLocation(parentPath)"
              >
                <span class="icon sm" data-icon="chevron-left" aria-hidden="true" />
                <span class="move-sheet-row-label">{{ t('Back') }}</span>
              </button>
            </li>
            <li v-for="f in folders" :key="f.path" role="option">
              <button
                type="button"
                class="move-sheet-row"
                :class="{ 'is-blocked': folderIntoSelf(f.path) }"
                :title="folderIntoSelf(f.path) ? t('Cannot move a folder into itself or its subfolder') : undefined"
                @click="setLocation(f.path)"
              >
                <span class="icon sm" data-icon="folder" aria-hidden="true" />
                <span class="move-sheet-row-label">{{ f.name }}</span>
                <span
                  class="icon sm move-sheet-row-chevron"
                  data-icon="chevron-right"
                  aria-hidden="true"
                />
              </button>
            </li>
            <li v-if="!folders.length" class="move-sheet-status">{{ t('No subfolders') }}</li>
          </template>
        </ul>
        <div v-show="viewMode === 'tree'" class="move-sheet-tree-pane">
          <FolderTree
            class="move-sheet-tree-list"
            :roots="[pickerRoot]"
            :active-path="pickerActive"
            @open="onTreeOpen"
            @toggle="onTreeToggle"
          />
        </div>
      </div>
    </div>
  </dialog>
</template>
