<script setup lang="ts">
import { computed, inject, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import type { DavClient, DavResource } from '@webdav-client/core';
import { formatBytes, formatDateTime } from '../format.js';
import { isHtmlFile } from '../preview/types.js';
import { isMarkdownFile, renderMarkdown } from '../preview/markdown.js';
import { isSvgName } from '../preview/metaProbe.js';
import { isEditableFile } from '../editor/editable.js';
import { canMethod } from '../dav/capabilities.js';
import { t, useI18n } from '../i18n/index.js';
import { measureMenu, placeAroundAnchor } from './menuPosition.js';
import { platformKey } from '../composables/platformKey.js';
import { usePreviewSheetMedia } from '../composables/usePreviewSheetMedia.js';
import CodePreview from './CodePreview.vue';

const { locale } = useI18n();
const platform = inject(platformKey, null);

const LS_SHEET_HEIGHT = 'wd_preview_sheet_height';
const LS_PANE_WIDTH = 'wd_preview_pane_width';
const CLOSE_MS = 320;

const props = defineProps<{
  open: boolean;
  item: DavResource | null;
  client: DavClient | null;
  items?: DavResource[];
  busy?: boolean;
  theme?: 'light' | 'dark';
  /** Overrides `client.get` — used for items inside an open archive. */
  blobLoader?: ((item: DavResource) => Promise<Blob>) | null;
}>();

const emit = defineEmits<{
  close: [];
  download: [item: DavResource];
  navigate: [item: DavResource];
  edit: [item: DavResource];
  delete: [item: DavResource];
  rename: [item: DavResource];
  move: [item: DavResource];
  copy: [item: DavResource];
  cut: [item: DavResource];
  properties: [item: DavResource];
  qr: [item: DavResource];
  open: [payload: { item: DavResource; blob: Blob }];
}>();

const dialogRef = ref<HTMLDialogElement | null>(null);
const sheetMounted = ref(false);
const sheetVisible = ref(false);
const sheetClosing = ref(false);
const fullscreen = ref(false);
const showMeta = ref(true);

const {
  loading,
  error,
  objectUrl,
  textContent,
  showRaw,
  mediaRef,
  extraMeta,
  statMeta,
  kind,
  load,
  clear: clearMedia,
  onMediaLoaded,
} = usePreviewSheetMedia({
  open: () => props.open,
  enabled: sheetMounted,
  item: () => props.item,
  client: () => props.client,
  blobLoader: () => props.blobLoader,
  platform: () => platform,
});

const isMarkdown = computed(
  () => kind.value === 'text' && !!props.item && isMarkdownFile(props.item.name, props.item.mime),
);
const isSvg = computed(
  () => !!props.item && isSvgName(props.item.name, props.item.mime),
);
const isHtml = computed(
  () => kind.value === 'text' && !!props.item && isHtmlFile(props.item.name, props.item.mime),
);
/** Types that have a rendered view and a text/source view. */
const canToggleSource = computed(
  () => isMarkdown.value || isHtml.value || (kind.value === 'image' && isSvg.value),
);
const showingSource = computed(
  () =>
    canToggleSource.value &&
    showRaw.value &&
    (isMarkdown.value || isHtml.value || isSvg.value),
);
const renderedMarkdown = computed(() =>
  textContent.value != null ? renderMarkdown(textContent.value) : '',
);

const fileExt = computed(() => {
  const name = props.item?.name || '';
  const i = name.lastIndexOf('.');
  return i > 0 ? `.${name.slice(i + 1).toLowerCase()}` : '—';
});

const canMutate = computed(() => !!props.item && !props.blobLoader);
const canEditItem = computed(() => {
  if (!canMutate.value || !props.item || props.item.isDir) return false;
  return isEditableFile(props.item.name, props.item.mime) && canMethod('PUT');
});
const canDeleteItem = computed(() => canMutate.value && canMethod('DELETE'));
const canRenameItem = computed(() => canMutate.value && canMethod('MOVE'));
const canCopyItem = computed(() => canMutate.value && canMethod('COPY'));
const canCutItem = computed(() => canMutate.value && canMethod('MOVE'));
const canMoveItem = computed(() => canMutate.value && canMethod('MOVE'));
const moreOpen = ref(false);
const moreBtnRef = ref<HTMLButtonElement | null>(null);
const moreMenuRef = ref<HTMLElement | null>(null);
const morePos = ref({ top: 0, left: 0 });

const metaRows = computed(() => {
  const base = props.item;
  if (!base) return [];
  const fresh = statMeta.value;
  const size = fresh?.size ?? base.size;
  const modified = fresh?.modified ?? base.modified;
  const etag = fresh?.etag ?? base.etag;
  const permissions = fresh?.permissions ?? base.permissions;
  const rows: { key: string; label: string; value: string }[] = [
    { key: 'name', label: t('Name'), value: base.name },
    { key: 'ext', label: t('Extension'), value: fileExt.value },
    { key: 'size', label: t('Size'), value: size != null ? formatBytes(size) : '—' },
  ];
  if (modified) {
    rows.push({ key: 'modified', label: t('Modified'), value: formatDateTime(modified) });
  }
  if (props.blobLoader) {
    rows.push({ key: 'permissions', label: t('Location'), value: t('Inside archive') });
  } else {
    rows.push({
      key: 'permissions',
      label: t('Permissions'),
      value: permissions || '—',
    });
    rows.push({ key: 'etag', label: 'ETag', value: etag || '—' });
  }
  for (const row of extraMeta.value) {
    rows.push({ key: `extra-${row.key}`, label: row.label, value: row.value });
  }
  if (base.path) rows.push({ key: 'path', label: t('Path'), value: base.path });
  return rows;
});

const siblings = computed(() =>
  (props.items || []).filter((i) => !i.isDir),
);
const currentIndex = computed(() => {
  if (!props.item) return -1;
  return siblings.value.findIndex((i) => i.path === props.item!.path);
});
const hasPrev = computed(() => currentIndex.value > 0);
const hasNext = computed(
  () => currentIndex.value >= 0 && currentIndex.value < siblings.value.length - 1,
);

function applyLayoutPrefs() {
  const dialog = dialogRef.value;
  if (!dialog) return;
  const h = parseInt(localStorage.getItem(LS_SHEET_HEIGHT) || '', 10);
  const w = parseInt(localStorage.getItem(LS_PANE_WIDTH) || '', 10);
  if (h >= 280 && h <= window.innerHeight * 0.92) {
    dialog.style.setProperty('--preview-sheet-height', `${h}px`);
  }
  if (w >= 28 && w <= 82) {
    dialog.style.setProperty('--preview-pane-width', `${w}%`);
  }
}

watch(
  () => props.item,
  () => {
    closeMore();
  },
);

watch(
  () => props.open,
  async (isOpen) => {
    document.body.classList.toggle('dialog', isOpen);
    const bg = document.querySelector('.bg');
    if (isOpen) {
      sheetClosing.value = false;
      fullscreen.value = false;
      sheetMounted.value = true;
      sheetVisible.value = false;
      await nextTick();
      applyLayoutPrefs();
      void load();
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          sheetVisible.value = true;
        });
      });
      bg?.addEventListener('click', onBgClose);
    } else {
      bg?.removeEventListener('click', onBgClose);
      closeMore();
      sheetVisible.value = false;
      sheetClosing.value = false;
      sheetMounted.value = false;
      fullscreen.value = false;
      clearMedia();
    }
  },
);

function onBgClose() {
  void onClose();
}

onUnmounted(() => {
  closeMore();
  document.body.classList.remove('dialog');
  document.querySelector('.bg')?.removeEventListener('click', onBgClose);
});

function goPrev() {
  if (!hasPrev.value) return;
  emit('navigate', siblings.value[currentIndex.value - 1]!);
}
function goNext() {
  if (!hasNext.value) return;
  emit('navigate', siblings.value[currentIndex.value + 1]!);
}

async function onClose() {
  if (sheetClosing.value || !sheetMounted.value) return;
  sheetVisible.value = false;
  sheetClosing.value = true;
  await new Promise((r) => setTimeout(r, CLOSE_MS));
  sheetMounted.value = false;
  sheetClosing.value = false;
  emit('close');
}

function toggleMeta() {
  showMeta.value = !showMeta.value;
}
function toggleRaw() {
  showRaw.value = !showRaw.value;
}
function toggleFullscreen() {
  fullscreen.value = !fullscreen.value;
}
function onDownload() {
  if (props.item) emit('download', props.item);
}
function onEdit() {
  if (props.item) emit('edit', props.item);
}
function onDelete() {
  if (props.item) emit('delete', props.item);
}
/** Open current preview with the host default handler (tab on web, OS app on desktop). */
async function onOpenLocal() {
  if (!props.item) return;
  try {
    let blob: Blob | null = null;
    if (objectUrl.value) {
      blob = await fetch(objectUrl.value).then((r) => r.blob());
    } else if (textContent.value != null) {
      blob = new Blob([textContent.value], {
        type: props.item.mime || 'text/plain',
      });
    } else if (props.blobLoader) {
      blob = await props.blobLoader(props.item);
    } else if (props.client) {
      const res = await props.client.get(props.item.path);
      blob = await res.blob();
    }
    if (!blob) return;
    emit('open', { item: props.item, blob });
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
}
function closeMore() {
  moreOpen.value = false;
  document.removeEventListener('mousedown', onMoreDoc);
}
function onMoreDoc(e: MouseEvent) {
  if ((e.target as HTMLElement).closest?.('.inline-menu, .preview-toolbar-btn[data-action="more"]')) {
    return;
  }
  closeMore();
}
/** Prefer opening above the ⋮ button (toolbar sits at the sheet bottom). */
async function toggleMore() {
  if (moreOpen.value) {
    closeMore();
    return;
  }
  const el = moreBtnRef.value;
  if (!el) return;
  const r = el.getBoundingClientRect();
  morePos.value = placeAroundAnchor(r, 180, 200, { preferAbove: true, align: 'right' });
  moreOpen.value = true;
  document.addEventListener('mousedown', onMoreDoc);
  await nextTick();
  const { width, height } = measureMenu(moreMenuRef.value, 180, 200);
  morePos.value = placeAroundAnchor(r, width, height, { preferAbove: true, align: 'right' });
}
function moreAct(fn: () => void) {
  closeMore();
  fn();
}

function onBackdrop(e: MouseEvent) {
  if (e.target === dialogRef.value) void onClose();
}

function onKey(e: KeyboardEvent) {
  if (!props.open || !sheetMounted.value) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    void onClose();
    return;
  }
  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    goPrev();
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    goNext();
  }
}

onMounted(() => window.addEventListener('keydown', onKey));
onUnmounted(() => window.removeEventListener('keydown', onKey));

function wireHeightResize(e: PointerEvent) {
  const dialog = dialogRef.value;
  const handle = e.currentTarget as HTMLElement;
  if (!dialog || fullscreen.value) return;
  e.preventDefault();
  handle.setPointerCapture(e.pointerId);
  const startY = e.clientY;
  const startH = dialog.getBoundingClientRect().height;
  const onMove = (ev: PointerEvent) => {
    const next = Math.min(window.innerHeight * 0.92, Math.max(280, startH + (startY - ev.clientY)));
    dialog.style.setProperty('--preview-sheet-height', `${next}px`);
  };
  const onUp = () => {
    handle.releasePointerCapture(e.pointerId);
    handle.removeEventListener('pointermove', onMove);
    handle.removeEventListener('pointerup', onUp);
    const h = parseInt(dialog.style.getPropertyValue('--preview-sheet-height'), 10);
    if (h) localStorage.setItem(LS_SHEET_HEIGHT, String(h));
  };
  handle.addEventListener('pointermove', onMove);
  handle.addEventListener('pointerup', onUp);
}

function wireColResize(e: PointerEvent) {
  const dialog = dialogRef.value;
  const handle = e.currentTarget as HTMLElement;
  if (!dialog) return;
  e.preventDefault();
  handle.setPointerCapture(e.pointerId);
  const body = dialog.querySelector('.preview-body');
  if (!body) return;
  const rect = body.getBoundingClientRect();
  const onMove = (ev: PointerEvent) => {
    const pct = Math.min(82, Math.max(28, ((ev.clientX - rect.left) / rect.width) * 100));
    dialog.style.setProperty('--preview-pane-width', `${pct}%`);
  };
  const onUp = () => {
    handle.releasePointerCapture(e.pointerId);
    handle.removeEventListener('pointermove', onMove);
    handle.removeEventListener('pointerup', onUp);
    const w = parseInt(dialog.style.getPropertyValue('--preview-pane-width'), 10);
    if (w) localStorage.setItem(LS_PANE_WIDTH, String(w));
  };
  handle.addEventListener('pointermove', onMove);
  handle.addEventListener('pointerup', onUp);
}
</script>

<template>
  <dialog
    v-if="sheetMounted"
    ref="dialogRef"
    class="preview preview-sheet"
    :class="{
      'preview-sheet-visible': sheetVisible && !sheetClosing,
      'preview-sheet-closing': sheetClosing,
      'preview-fullscreen': fullscreen,
    }"
    :data-i18n="locale"
    open
    @click="onBackdrop"
  >
    <div class="preview-shell" :class="{ 'preview-sidebar-hidden': !showMeta }" @click.stop>
      <div
        class="preview-resize-handle"
        role="separator"
        :aria-label="t('Resize height')"
        aria-hidden="true"
        @pointerdown="wireHeightResize"
      />
      <header class="preview-header">
        <div class="preview-header-left">
          <button
            type="button"
            class="preview-header-btn"
            :aria-label="t('Close')"
            :title="t('Close')"
            @click="onClose"
          >
            <span class="icon md" data-icon="close" aria-hidden="true" />
          </button>
        </div>
        <div class="preview-header-title">
          <span class="icon md preview-file-icon" data-icon="open-file" aria-hidden="true" />
          <span class="preview-filename" :title="item?.name">{{ item?.name }}</span>
        </div>
        <div class="preview-header-actions">
          <button
            v-if="canToggleSource"
            type="button"
            class="preview-header-btn preview-source-toggle"
            :class="{ active: showRaw }"
            :aria-label="t('Source')"
            :title="t('Source')"
            @click="toggleRaw"
          >
            <span class="icon md" data-icon="code" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="preview-header-btn preview-sidebar-toggle"
            :class="{ active: showMeta }"
            :aria-label="showMeta ? t('Hide panel') : t('Show panel')"
            :title="showMeta ? t('Hide panel') : t('Show panel')"
            @click="toggleMeta"
          >
            <span class="icon md preview-sidebar-icon" data-icon="panel-right" aria-hidden="true" />
          </button>
          <button
            v-if="siblings.length > 1"
            type="button"
            class="preview-header-btn"
            :disabled="!hasPrev"
            :aria-label="t('Previous')"
            :title="t('Previous')"
            @click="goPrev"
          >
            <span class="icon md" data-icon="chevron-left" aria-hidden="true" />
          </button>
          <button
            v-if="siblings.length > 1"
            type="button"
            class="preview-header-btn"
            :disabled="!hasNext"
            :aria-label="t('Next')"
            :title="t('Next')"
            @click="goNext"
          >
            <span class="icon md" data-icon="chevron-right" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="preview-header-btn"
            :aria-label="fullscreen ? t('Exit fullscreen') : t('Fullscreen')"
            :title="fullscreen ? t('Exit fullscreen') : t('Fullscreen')"
            @click="toggleFullscreen"
          >
            <span
              class="icon md preview-fullscreen-icon"
              :data-icon="fullscreen ? 'collapse' : 'expand'"
              aria-hidden="true"
            />
          </button>
        </div>
      </header>
      <div class="preview-body">
        <div class="preview-pane-wrap">
          <div
            class="preview-pane"
            :class="{
              'preview-pane-content':
                (kind === 'image' && !(isSvg && showRaw)) ||
                kind === 'audio' ||
                kind === 'video' ||
                (isHtml && !showRaw),
              'preview-pane-code': kind === 'text' || showingSource,
              'preview-pane-loading': loading,
            }"
            :aria-label="t('Preview')"
          >
            <div v-if="loading" class="preview-loading-skeleton" role="status" aria-live="polite">
              <span class="preview-loading-label">{{ t('Loading…') }}</span>
            </div>
            <p v-else-if="error" class="preview-error">{{ error }}</p>
            <div v-else-if="kind === 'image' && !(isSvg && showRaw)" class="img_preview">
              <img
                ref="mediaRef"
                :src="objectUrl || ''"
                :alt="item?.name"
                @load="onMediaLoaded"
              />
            </div>
            <iframe
              v-else-if="kind === 'pdf' && objectUrl"
              class="preview-iframe"
              :src="objectUrl"
              :title="item?.name"
            />
            <div v-else-if="kind === 'audio' && objectUrl" class="media_preview">
              <audio
                ref="mediaRef"
                :src="objectUrl"
                controls
                autoplay
                @loadedmetadata="onMediaLoaded"
              />
            </div>
            <div v-else-if="kind === 'video' && objectUrl" class="media_preview">
              <video
                ref="mediaRef"
                :src="objectUrl"
                controls
                autoplay
                @loadedmetadata="onMediaLoaded"
              />
            </div>
            <div
              v-else-if="kind === 'text' && isMarkdown && !showRaw"
              class="markdown-body"
              v-html="renderedMarkdown"
            />
            <iframe
              v-else-if="kind === 'text' && isHtml && !showRaw && textContent != null"
              class="preview-iframe preview-html-frame"
              sandbox="allow-same-origin"
              :srcdoc="textContent"
              :title="item?.name"
            />
            <div
              v-else-if="kind === 'text' || (kind === 'image' && isSvg && showRaw)"
              class="code_preview"
            >
              <CodePreview
                v-if="textContent != null"
                :text="textContent"
                :name="item?.name"
                :mime="item?.mime"
                :theme="theme === 'light' ? 'light' : 'dark'"
              />
            </div>
            <div v-else class="preview-file-placeholder">
              <span class="icon xl preview-file-icon" data-icon="open-file" aria-hidden="true" />
              <p class="preview-file-name">{{ item?.name }}</p>
            </div>
          </div>
        </div>
        <div
          class="preview-col-resize"
          role="separator"
          aria-hidden="true"
          @pointerdown="wireColResize"
        />
        <div class="preview-sidebar">
          <dl class="preview-meta" :data-i18n="locale">
            <div v-for="row in metaRows" :key="row.key" class="preview-meta-row">
              <dt>{{ row.label }}</dt>
              <dd>{{ row.value }}</dd>
            </div>
          </dl>
          <div class="preview-toolbar" data-preview-toolbar>
            <button
              type="button"
              class="preview-toolbar-btn"
              data-action="open"
              :aria-label="t('Open')"
              :title="t('Open')"
              @click="onOpenLocal"
            >
              <span class="icon md" data-icon="open-file" aria-hidden="true" />
            </button>
            <button
              v-if="canEditItem"
              type="button"
              class="preview-toolbar-btn"
              data-action="edit"
              :aria-label="t('Edit')"
              :title="t('Edit')"
              @click="onEdit"
            >
              <span class="icon md" data-icon="edit" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="preview-toolbar-btn"
              data-action="download"
              :aria-label="t('Download')"
              :title="t('Download')"
              @click="onDownload"
            >
              <span class="icon md" data-icon="download" aria-hidden="true" />
            </button>
            <button
              v-if="canDeleteItem"
              type="button"
              class="preview-toolbar-btn"
              data-action="delete"
              :aria-label="t('Delete')"
              :title="t('Delete')"
              @click="onDelete"
            >
              <span class="icon md" data-icon="delete" aria-hidden="true" />
            </button>
            <button
              v-if="canMutate"
              ref="moreBtnRef"
              type="button"
              class="preview-toolbar-btn"
              data-action="more"
              :aria-label="t('More')"
              :title="t('More')"
              @click="toggleMore"
            >
              <span class="icon md" data-icon="more" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  </dialog>
  <Teleport to="body">
    <div
      v-if="moreOpen && item"
      ref="moreMenuRef"
      class="inline-menu open preview-more-menu"
      :data-i18n="locale"
      :style="{ position: 'fixed', top: `${morePos.top}px`, left: `${morePos.left}px`, zIndex: 4000 }"
      role="menu"
      @mousedown.stop
    >
      <ul>
        <li
          v-if="canRenameItem"
          data-icon="rename"
          tabindex="0"
          @click="moreAct(() => emit('rename', item!))"
        >
          {{ t('Rename') }}
        </li>
        <li
          v-if="canCopyItem"
          data-icon="copy"
          tabindex="0"
          @click="moreAct(() => emit('copy', item!))"
        >
          {{ t('Copy') }}
        </li>
        <li
          v-if="canCutItem"
          data-icon="cut"
          tabindex="0"
          @click="moreAct(() => emit('cut', item!))"
        >
          {{ t('Cut') }}
        </li>
        <li
          v-if="canMoveItem"
          data-icon="move"
          tabindex="0"
          @click="moreAct(() => emit('move', item!))"
        >
          {{ t('Move to…') }}
        </li>
        <li
          data-icon="qr-code"
          tabindex="0"
          @click="moreAct(() => emit('qr', item!))"
        >
          {{ t('QR Code') }}
        </li>
        <li
          data-icon="info"
          tabindex="0"
          @click="moreAct(() => emit('properties', item!))"
        >
          {{ t('Properties') }}
        </li>
      </ul>
    </div>
  </Teleport>
</template>
