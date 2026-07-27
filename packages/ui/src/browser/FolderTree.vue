<script setup lang="ts">
import type { TreeNode } from '../tree/types.js';
import { t, useI18n } from '../i18n/index.js';
import FolderTreeNode from './FolderTreeNode.vue';

const { locale } = useI18n();

defineProps<{
  roots: TreeNode[];
  activePath: string;
}>();

const emit = defineEmits([
  'open',
  'toggle',
  'delete',
  'rename',
  'move',
  'copy',
  'cut',
  'select',
  'properties',
  'qr',
]);

function isActive(node: TreeNode, activePath: string): boolean {
  const a = activePath.replace(/\/+$/, '') || '';
  const p = node.path.replace(/\/+$/, '') || '';
  return decodeURIComponent(a) === decodeURIComponent(p);
}
</script>

<template>
  <ul class="wd-tree-list" role="tree" :data-i18n="locale">
    <li v-if="!roots.length" style="padding: 16px; text-align: center; color: var(--g3-color)">
      {{ t('No folders') }}
    </li>
    <FolderTreeNode
      v-for="(node, index) in roots"
      :key="node.path"
      :node="node"
      :prefixes="[]"
      :is-last="index === roots.length - 1"
      :is-active="isActive(node, activePath)"
      :active-path="activePath"
      @open="emit('open', $event)"
      @toggle="emit('toggle', $event)"
      @delete="emit('delete', $event)"
      @rename="emit('rename', $event)"
      @move="emit('move', $event)"
      @copy="emit('copy', $event)"
      @cut="emit('cut', $event)"
      @select="emit('select', $event)"
      @properties="emit('properties', $event)"
      @qr="emit('qr', $event)"
    />
  </ul>
</template>
