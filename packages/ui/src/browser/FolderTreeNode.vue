<script setup lang="ts">
import { computed, inject, ref } from 'vue';
import type { DavResource } from '@webdav-client/core';
import { folderIconId } from '../format.js';
import { itemTagsKey } from '../composables/metaKeys.js';
import { tagHex } from '../composables/useItemTags.js';
import {
  hasTreeSubfolders,
  type TreeNode,
} from '../tree/types.js';
import ItemMenu from './ItemMenu.vue';

defineOptions({ name: 'FolderTreeNode' });

const props = defineProps<{
  node: TreeNode;
  prefixes?: boolean[];
  isLast?: boolean;
  isActive: boolean;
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

const itemTags = inject(itemTagsKey, null);
const menuRef = ref<{ openAt: (x: number, y: number) => void } | null>(null);

const tagColor = computed(() => {
  if (!itemTags) return null;
  void itemTags.revision.value;
  return tagHex(itemTags.get(props.node.path));
});

/** Synthetic DAV folder resource for ItemMenu parity with listing. */
function asResource(node: TreeNode): DavResource {
  const path = node.path.endsWith('/') ? node.path : `${node.path}/`;
  return {
    href: path,
    path,
    name: node.name,
    isDir: true,
    size: null,
    mime: null,
    etag: null,
    modified: null,
    created: null,
    permissions: null,
    childCount: node.childCount,
    hasPreview: null,
    quotaAvailable: null,
    quotaUsed: null,
  };
}

function onClick(e: MouseEvent) {
  const t = e.target as HTMLElement;
  if (t.closest('.wd-tree-item-toggle, .item-menu, .inline-menu, .item-menu-host')) return;
  emit('open', props.node.path);
}

function onToggle(e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
  emit('toggle', props.node);
}

function onContextMenu(e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
  menuRef.value?.openAt(e.clientX, e.clientY);
}

function childActive(child: TreeNode): boolean {
  const a = props.activePath.replace(/\/+$/, '') || '';
  const p = child.path.replace(/\/+$/, '') || '';
  return decodeURIComponent(a) === decodeURIComponent(p);
}
</script>

<template>
  <li class="wd-tree-item" :class="{ expanded: node.expanded }">
    <div
      class="wd-tree-item-btn"
      :class="{ active: isActive }"
      :data-folder-uri="node.path"
      role="button"
      tabindex="0"
      @click="onClick"
      @keydown.enter.prevent="emit('open', node.path)"
      @keydown.space.prevent="emit('open', node.path)"
      @contextmenu="onContextMenu"
    >
      <span
        v-for="(line, i) in prefixes || []"
        :key="i"
        class="wd-tree-branch"
        :class="{ line }"
      />
      <span
        class="wd-tree-branch connector"
        :class="isLast ? 'last' : 'mid'"
      />
      <button
        type="button"
        class="wd-tree-item-toggle"
        :class="{
          loading: node.expanding,
          empty: !node.expanding && !hasTreeSubfolders(node),
        }"
        tabindex="-1"
        :aria-label="node.expanded ? 'Collapse' : 'Expand'"
        @click.stop="onToggle"
        @mousedown.stop
      >
        <template v-if="!node.expanding">
          {{ node.expanded ? '−' : hasTreeSubfolders(node) ? '+' : '·' }}
        </template>
      </button>
      <div class="wd-tree-item-label">
        <span
          class="wd-tree-item-icon"
          :class="{ tagged: !!tagColor }"
          :style="tagColor ? { '--item-tag-color': tagColor } : undefined"
          :data-icon="
            folderIconId({ childCount: node.childCount, expanded: node.expanded })
          "
        />
        <span class="wd-tree-item-name">{{ node.name }}</span>
      </div>
      <div class="item-menu-host">
        <ItemMenu
          ref="menuRef"
          hide-trigger
          :item="asResource(node)"
          @open="emit('open', $event.path)"
          @delete="emit('delete', $event)"
          @rename="emit('rename', $event)"
          @move="emit('move', $event)"
          @copy="emit('copy', $event)"
          @cut="emit('cut', $event)"
          @select="emit('select', $event)"
          @properties="emit('properties', $event)"
          @qr="emit('qr', $event)"
        />
      </div>
    </div>
    <ul
      v-if="node.expanded && node.children.length"
      class="wd-tree-item-children"
    >
      <FolderTreeNode
        v-for="(child, index) in node.children"
        :key="child.path"
        :node="child"
        :prefixes="[...(prefixes || []), !isLast]"
        :is-last="index === node.children.length - 1"
        :is-active="childActive(child)"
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
  </li>
</template>
