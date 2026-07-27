<script setup lang="ts">
import { ref, toRef, watch } from 'vue';
import { t, useI18n } from '../i18n/index.js';
import { useSheetMotion } from '../composables/useSheetMotion.js';

const { locale } = useI18n();

const props = defineProps<{
  open: boolean;
  title: string;
  subtitle?: string;
  busy?: boolean;
  sheetClass?: string;
  /** Optional sibling navigation (properties / preview-like). */
  showNav?: boolean;
  hasPrev?: boolean;
  hasNext?: boolean;
}>();

const emit = defineEmits<{
  close: [];
  prev: [];
  next: [];
}>();

const fullscreen = ref(false);

const { dialogRef, mounted, visible, closing, requestClose } = useSheetMotion({
  open: toRef(props, 'open'),
  onRequestClose: () => emit('close'),
});

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) fullscreen.value = false;
  },
);

watch(mounted, (on) => {
  if (!on || !dialogRef.value) return;
  const v = parseInt(localStorage.getItem('wd_info_sheet_height') || '', 10);
  if (v >= 280 && v <= window.innerHeight * 0.92) {
    dialogRef.value.style.setProperty('--move-sheet-height', `${v}px`);
  }
});

function onKey(e: KeyboardEvent) {
  if (!props.open) return;
  if (e.key === 'Escape') {
    void requestClose();
    return;
  }
  if (!props.showNav) return;
  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    emit('prev');
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    emit('next');
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) window.addEventListener('keydown', onKey);
    else window.removeEventListener('keydown', onKey);
  },
);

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
    if (h) localStorage.setItem('wd_info_sheet_height', String(h));
  };
  handle.addEventListener('pointermove', onMove);
  handle.addEventListener('pointerup', onUp);
}
</script>

<template>
  <dialog
    v-if="mounted"
    ref="dialogRef"
    class="move-sheet info-sheet"
    :class="[
      sheetClass,
      {
        'move-sheet-visible': visible && !closing,
        'move-sheet-closing': closing,
        'move-sheet-fullscreen': fullscreen,
      },
    ]"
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
      <header class="move-sheet-header" :class="{ 'info-sheet-busy': busy }">
        <div class="move-sheet-header-left">
          <button
            type="button"
            class="preview-header-btn info-sheet-close"
            :aria-label="t('Close')"
            @click="requestClose"
          >
            <span class="icon md" data-icon="close" aria-hidden="true" />
          </button>
        </div>
        <div class="move-sheet-header-center">
          <h2 class="move-sheet-title" :title="title">{{ title }}</h2>
          <span v-if="subtitle" class="move-sheet-item-name">{{ subtitle }}</span>
        </div>
        <div class="move-sheet-header-actions">
          <span class="info-sheet-busy icon md nav-loading" aria-hidden="true" />
          <template v-if="showNav">
            <button
              type="button"
              class="preview-header-btn"
              :disabled="!hasPrev"
              :aria-label="t('Previous')"
              :title="t('Previous')"
              @click="emit('prev')"
            >
              <span class="icon md" data-icon="chevron-left" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="preview-header-btn"
              :disabled="!hasNext"
              :aria-label="t('Next')"
              :title="t('Next')"
              @click="emit('next')"
            >
              <span class="icon md" data-icon="chevron-right" aria-hidden="true" />
            </button>
          </template>
          <button
            type="button"
            class="preview-header-btn"
            :aria-label="fullscreen ? t('Exit fullscreen') : t('Fullscreen')"
            @click="fullscreen = !fullscreen"
          >
            <span
              class="icon md info-sheet-fs-icon"
              :data-icon="fullscreen ? 'collapse' : 'expand'"
              aria-hidden="true"
            />
          </button>
        </div>
      </header>
      <div class="info-sheet-body">
        <slot />
      </div>
    </div>
  </dialog>
</template>
