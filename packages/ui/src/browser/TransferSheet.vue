<script setup lang="ts">
import { computed, onUnmounted, ref, toRef, watch } from 'vue';
import type { DavResource } from '@webdav-client/core';
import { displayFromPath, entryIcon, entryMeta, labelFromPath } from '../dav/transferDisplay.js';
import { useSheetMotion } from '../composables/useSheetMotion.js';
import { t, useI18n } from '../i18n/index.js';

const { locale } = useI18n();

const LS_HEIGHT_KEY = 'wd_transfer_sheet_height';

const props = defineProps<{
  open: boolean;
  entries: DavResource[];
  destFolder: string;
  destLabel?: string;
  mode?: 'move' | 'copy';
  canMove?: boolean;
  canCopy?: boolean;
  issue?: (entry: DavResource, mode: 'move' | 'copy') => string | null;
}>();

const emit = defineEmits<{
  cancel: [];
  apply: [payload: { mode: 'move' | 'copy'; entries: DavResource[] }];
}>();

const transferMode = ref<'move' | 'copy'>('move');
const checked = ref<Set<string>>(new Set());
const fullscreen = ref(false);
const { dialogRef, mounted, visible, closing, requestClose } = useSheetMotion({
  open: toRef(props, 'open'),
  onRequestClose: () => emit('cancel'),
});

/** Avoid shadowing prop names `canMove` / `canCopy` in the template. */
const moveAllowed = computed(() => props.canMove !== false);
const copyAllowed = computed(() => props.canCopy !== false);

const destLabel = computed(() => props.destLabel || labelFromPath(props.destFolder));
const destPath = computed(() => displayFromPath(props.destFolder));
const selectedEntries = computed(() => props.entries.filter((e) => checked.value.has(e.path)));
const applyDisabled = computed(() => selectedEntries.value.length === 0);
const verb = computed(() => (transferMode.value === 'move' ? t('Move') : t('Copy')));

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    fullscreen.value = false;
    transferMode.value =
      props.mode === 'copy'
        ? copyAllowed.value
          ? 'copy'
          : 'move'
        : moveAllowed.value
          ? 'move'
          : 'copy';
    checked.value = new Set(props.entries.map((e) => e.path));
  },
);

watch(mounted, (on) => {
  if (!on || !dialogRef.value) return;
  const v = parseInt(localStorage.getItem(LS_HEIGHT_KEY) || '', 10);
  if (v >= 280 && v <= window.innerHeight * 0.92) {
    dialogRef.value.style.setProperty('--move-sheet-height', `${v}px`);
  }
});

function entryIssue(entry: DavResource): string | null {
  return props.issue ? props.issue(entry, transferMode.value) : null;
}

function toggleCheck(entry: DavResource) {
  const next = new Set(checked.value);
  if (next.has(entry.path)) next.delete(entry.path);
  else next.add(entry.path);
  checked.value = next;
}

function setTransferMode(next: 'move' | 'copy') {
  if (next === 'move' && !moveAllowed.value) return;
  if (next === 'copy' && !copyAllowed.value) return;
  transferMode.value = next;
}

function onApply() {
  if (applyDisabled.value) return;
  emit('apply', { mode: transferMode.value, entries: selectedEntries.value });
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
    if (h) localStorage.setItem(LS_HEIGHT_KEY, String(h));
  };
  handle.addEventListener('pointermove', onMove);
  handle.addEventListener('pointerup', onUp);
}
</script>

<template>
  <dialog
    v-if="mounted"
    ref="dialogRef"
    class="transfer-sheet move-sheet"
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
            class="preview-header-btn transfer-sheet-close"
            :aria-label="t('Close')"
            @click="requestClose"
          >
            <span class="icon md" data-icon="close" aria-hidden="true" />
          </button>
        </div>
        <div class="move-sheet-header-center">
          <h2 class="move-sheet-title">{{ t('Move or copy') }}</h2>
          <span class="move-sheet-item-name" :title="destPath">{{ destLabel }}</span>
        </div>
        <div class="move-sheet-header-actions">
          <button
            type="button"
            class="preview-header-btn"
            :aria-label="fullscreen ? t('Exit fullscreen') : t('Fullscreen')"
            @click="fullscreen = !fullscreen"
          >
            <span
              class="icon md transfer-sheet-fs-icon"
              :data-icon="fullscreen ? 'collapse' : 'expand'"
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            class="preview-header-btn editor-save-btn transfer-sheet-apply"
            :aria-label="t('Apply')"
            :disabled="applyDisabled"
            @click="onApply"
          >
            <span class="icon md" data-icon="check" aria-hidden="true" />
          </button>
        </div>
      </header>
      <div class="transfer-sheet-body">
        <div class="transfer-sheet-dest">
          <span class="transfer-sheet-dest-icon icon lg" data-icon="folder-open" aria-hidden="true" />
          <div class="transfer-sheet-dest-text">
            <strong class="transfer-sheet-dest-name" :title="destPath">{{ destLabel }}</strong>
            <span class="transfer-sheet-dest-path">{{ destPath }}</span>
          </div>
        </div>
        <div class="transfer-sheet-segment" role="group" :aria-label="t('Move or copy')">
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
        <ul class="transfer-sheet-list">
          <li
            v-for="entry in entries"
            :key="entry.path"
            class="transfer-sheet-item"
            :class="{ 'is-excluded': !checked.has(entry.path) }"
          >
            <label class="transfer-sheet-item-label">
              <input
                type="checkbox"
                class="transfer-sheet-check"
                :checked="checked.has(entry.path)"
                @change="toggleCheck(entry)"
              />
              <span
                class="transfer-sheet-item-icon icon"
                :data-icon="entryIcon(entry)"
                aria-hidden="true"
              />
              <span class="transfer-sheet-item-row">
                <span class="transfer-sheet-item-name">{{ entry.name }}</span>
                <span class="transfer-sheet-item-meta">{{ entryMeta(entry) }}</span>
              </span>
              <span
                v-if="entryIssue(entry)"
                class="transfer-sheet-item-issue"
                :title="entryIssue(entry)!"
              >{{ entryIssue(entry) }}</span>
            </label>
          </li>
        </ul>
      </div>
      <footer class="transfer-sheet-footer">
        <button
          type="button"
          class="transfer-sheet-submit dlg-btn dlg-btn-primary"
          :disabled="applyDisabled"
          @click="onApply"
        >
          {{ verb }}
        </button>
      </footer>
    </div>
  </dialog>
</template>
