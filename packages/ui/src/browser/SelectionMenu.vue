<script setup lang="ts">
import { nextTick, onUnmounted, ref, watch } from 'vue';
import { canMethod } from '../dav/capabilities.js';
import { t, useI18n } from '../i18n/index.js';
import { bindOutsideDismiss } from './dismissOutside.js';
import { measureMenu, placeAtPointer } from './menuPosition.js';

const { locale } = useI18n();

defineProps<{
  hasFiles: boolean;
}>();

const emit = defineEmits<{
  download: [];
  copy: [];
  cut: [];
  move: [];
  delete: [];
  selectAll: [];
  clear: [];
  properties: [];
}>();

const open = ref(false);
const menuEl = ref<HTMLElement | null>(null);
const pos = ref({ top: 0, left: 0 });
const pointer = ref({ x: 0, y: 0 });
let unbindOutside: (() => void) | null = null;

function closeSelf() {
  open.value = false;
}

function openAt(clientX: number, clientY: number) {
  pointer.value = { x: clientX, y: clientY };
  open.value = true;
}

defineExpose({ openAt });

watch(open, async (isOpen) => {
  unbindOutside?.();
  unbindOutside = null;
  if (!isOpen) {
    document.body.classList.remove('menu');
    window.removeEventListener('wd-close-popovers', closeSelf);
    return;
  }
  await nextTick();
  const { width, height } = measureMenu(menuEl.value, 220, 200);
  pos.value = placeAtPointer(pointer.value.x, pointer.value.y, width, height);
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
  document.body.classList.remove('menu');
});

function act(fn: () => void) {
  open.value = false;
  fn();
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      ref="menuEl"
      class="inline-menu open selection-context-menu"
      :data-i18n="locale"
      :style="{ position: 'fixed', top: `${pos.top}px`, left: `${pos.left}px` }"
      role="menu"
      @mousedown.stop
    >
      <ul>
        <li class="menu-toolbar">
          <div class="menu-toolbar-inner">
            <button
              v-if="hasFiles"
              type="button"
              class="menu-toolbar-btn"
              data-icon="download"
              :aria-label="t('Download')"
              :title="t('Download')"
              @click="act(() => emit('download'))"
            />
            <button
              v-if="canMethod('COPY')"
              type="button"
              class="menu-toolbar-btn"
              data-icon="copy"
              :aria-label="t('Copy')"
              :title="t('Copy')"
              @click="act(() => emit('copy'))"
            />
            <button
              v-if="canMethod('MOVE')"
              type="button"
              class="menu-toolbar-btn"
              data-icon="cut"
              :aria-label="t('Cut')"
              :title="t('Cut')"
              @click="act(() => emit('cut'))"
            />
            <button
              v-if="canMethod('DELETE')"
              type="button"
              class="menu-toolbar-btn"
              data-icon="delete"
              :aria-label="t('Delete')"
              :title="t('Delete')"
              @click="act(() => emit('delete'))"
            />
          </div>
        </li>
        <li class="menu-separator" />
        <li data-icon="select-all" tabindex="0" @click="act(() => emit('selectAll'))">
          {{ t('Select all') }}
        </li>
        <li
          v-if="canMethod('MOVE')"
          data-icon="move"
          tabindex="0"
          @click="act(() => emit('move'))"
        >
          {{ t('Move to…') }}
        </li>
        <li data-icon="close" tabindex="0" @click="act(() => emit('clear'))">
          {{ t('Cancel selection') }}
        </li>
        <li class="menu-separator" />
        <li data-icon="info" tabindex="0" @click="act(() => emit('properties'))">
          {{ t('Properties') }}
        </li>
      </ul>
    </div>
  </Teleport>
</template>
