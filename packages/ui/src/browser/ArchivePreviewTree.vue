<script setup lang="ts">
import type { DavClient, DavResource } from '@webdav-client/core';
import type { Platform } from '@webdav-client/platform-api';
import { toRef, watch } from 'vue';
import { t } from '../i18n/index.js';
import { useArchivePreviewTree } from '../composables/useArchivePreviewTree.js';

const props = defineProps<{
  open: boolean;
  item: DavResource | null;
  client: DavClient | null;
  platform: Platform | null;
  blobLoader?: unknown;
}>();

const {
  active,
  loading,
  error,
  rows,
  metaRows,
  statusText,
  toggle,
  formatSize,
} = useArchivePreviewTree({
  open: toRef(props, 'open'),
  item: toRef(props, 'item'),
  client: toRef(props, 'client'),
  platform: toRef(props, 'platform'),
  blobLoader: toRef(props, 'blobLoader'),
});

const emit = defineEmits<{
  meta: [rows: { key: string; label: string; value: string }[]];
}>();

watch(
  metaRows,
  (rows) => emit('meta', rows),
  { immediate: true },
);

defineExpose({ active, metaRows });
</script>

<template>
  <div v-if="active" class="archive-pane-preview">
    <div class="archive-preview-meta">
      <span class="archive-preview-status">{{ statusText }}</span>
    </div>
    <div class="archive-tree-scroll" role="tree">
      <div v-if="loading" class="archive-tree-loading">{{ t('Loading…') }}</div>
      <div v-else-if="error" class="archive-tree-error">{{ error }}</div>
      <div v-else-if="!rows.length" class="archive-tree-empty">{{ t('No results') }}</div>
      <template v-else>
        <div
          v-for="row in rows"
          :key="row.key"
          class="archive-tree-row"
          :class="{ 'archive-tree-dir': row.isDir }"
          role="treeitem"
          :aria-expanded="row.isDir ? row.expanded : undefined"
          :aria-level="row.depth + 1"
          @click="row.isDir && row.hasChildren ? toggle(row.path) : undefined"
        >
          <span class="archive-tree-rails" aria-hidden="true">
            <span
              v-for="(cont, i) in row.guides"
              :key="i"
              class="archive-tree-rail"
              :class="{ cont }"
            />
            <span
              class="archive-tree-rail elbow"
              :class="{ last: row.isLast }"
            />
          </span>
          <button
            v-if="row.isDir && row.hasChildren"
            type="button"
            class="archive-tree-toggle"
            tabindex="-1"
            :aria-label="row.name"
            @click.stop="toggle(row.path)"
          >
            <span class="archive-tree-chevron" aria-hidden="true">{{
              row.expanded ? '▾' : '▸'
            }}</span>
          </button>
          <span
            v-else-if="row.isDir"
            class="archive-tree-spacer"
            aria-hidden="true"
          />
          <span
            v-else
            class="archive-tree-file-icon icon"
            data-icon="file"
            aria-hidden="true"
          />
          <span class="archive-tree-name" :title="row.path">{{
            row.name
          }}</span>
          <span v-if="!row.isDir" class="archive-tree-size">{{
            formatSize(row.size)
          }}</span>
        </div>
      </template>
    </div>
  </div>
</template>
