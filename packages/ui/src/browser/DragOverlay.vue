<script setup lang="ts">
import type { DavResource } from '@webdav-client/core';
import { computed } from 'vue';
import type { DropTargetInfo } from '../composables/useDragTransfer.js';
import { t } from '../i18n/index.js';

const props = defineProps<{
  dragActive: boolean;
  dragEntries: DavResource[];
  dragPointer: { x: number; y: number };
  dropTarget: DropTargetInfo | null;
  dropInvalid: boolean;
}>();

const dropHintText = computed(() => {
  if (props.dropInvalid) return t('Cannot drop here');
  if (props.dropTarget?.isBack) return t('Drop to parent folder');
  return t('Drop into %s', props.dropTarget?.name || '');
});

const dropRingStyle = computed(() => {
  const target = props.dropTarget;
  if (!target) return null;
  const pad = target.isTree ? 2 : 4;
  const r = target.rect;
  return {
    top: `${Math.max(0, r.top - pad)}px`,
    left: `${Math.max(0, r.left - pad)}px`,
    width: `${Math.max(0, r.width + pad * 2)}px`,
    height: `${Math.max(0, r.height + pad * 2)}px`,
  };
});

const dragGhostStyle = computed(() => {
  // Keep the stack glued to the pointer (small nudge so the cursor isn't dead-center on the icon).
  return {
    transform: `translate(${props.dragPointer.x + 6}px, ${props.dragPointer.y + 4}px)`,
  };
});
</script>

<template>
  <div
    v-if="dragActive && dragEntries.length"
    class="wd-drag-float"
    :class="dragEntries.length > 1 ? 'is-multi' : 'is-single'"
    :style="dragGhostStyle"
  >
    <div class="wd-drag-float-stack" aria-hidden="true">
      <span v-if="dragEntries.length > 1" class="wd-drag-float-badge">{{ dragEntries.length }}</span>
      <span v-if="dragEntries.length > 1" class="wd-drag-float-card wd-drag-float-card-2" />
      <span v-if="dragEntries.length > 1" class="wd-drag-float-card wd-drag-float-card-1" />
      <span class="wd-drag-float-card wd-drag-float-card-0">
        <span class="icon" :data-icon="dragEntries[0]?.isDir ? 'folder' : 'open-file'" />
      </span>
    </div>
    <div
      v-if="dragEntries.length === 1"
      class="wd-drag-float-caption"
    ><span class="wd-drag-float-caption-text">{{ dragEntries[0]?.name || '' }}</span></div>
  </div>
  <div
    v-if="dragActive && dropTarget && dropRingStyle"
    class="wd-drop-ring"
    :class="{
      'wd-drop-ring-invalid': dropInvalid,
      'wd-drop-ring-active': !dropInvalid,
      'wd-drop-ring-tree': dropTarget.isTree,
    }"
    :style="{ ...dropRingStyle, display: 'block' }"
    aria-hidden="true"
  />
  <div
    v-if="dragActive && dropTarget"
    class="wd-drop-hint wd-drop-hint-visible"
    :class="{ 'wd-drop-hint-invalid': dropInvalid }"
  >
    <span class="wd-drop-hint-icon icon" :data-icon="dropTarget.isBack ? 'folder-up' : 'folder-open'" />
    <span class="wd-drop-hint-text">{{ dropHintText }}</span>
  </div>
</template>
