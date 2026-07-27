<script setup lang="ts">
import { computed } from 'vue';
import type { DavResource } from '@webdav-client/core';
import type {
  FolderPropsMeta,
  FolderPropsStats,
  PropsExtraRow,
} from '../composables/shell/useItemExtras.js';
import { formatBytes, formatDateTime } from '../format.js';
import { t, useI18n } from '../i18n/index.js';
import InfoSheet from './InfoSheet.vue';

const { locale } = useI18n();

const props = defineProps<{
  open: boolean;
  item: DavResource | null;
  meta: FolderPropsMeta | null;
  stats: FolderPropsStats;
  extras?: PropsExtraRow[];
  busy: boolean;
  /** Listing siblings for ←/→ navigation (same idea as preview sheet). */
  items?: DavResource[];
  /** Server name shown on the Path row. */
  serverLabel?: string | null;
}>();

const emit = defineEmits<{
  close: [];
  navigate: [item: DavResource];
}>();

const isDir = computed(() => !!props.item?.isDir);

const siblings = computed(() => props.items || []);
const currentIndex = computed(() => {
  if (!props.item) return -1;
  return siblings.value.findIndex((i) => i.path === props.item!.path);
});
const hasPrev = computed(() => currentIndex.value > 0);
const hasNext = computed(
  () => currentIndex.value >= 0 && currentIndex.value < siblings.value.length - 1,
);
const showNav = computed(() => siblings.value.length > 1);

const fileExt = computed(() => {
  const name = props.item?.name || '';
  const i = name.lastIndexOf('.');
  return i > 0 ? `.${name.slice(i + 1).toLowerCase()}` : '—';
});

const rows = computed(() => {
  const item = props.item;
  if (!item) return [];
  const meta = props.meta;
  const list: { key: string; label: string; value: string }[] = [
    { key: 'name', label: t('Name'), value: item.name },
  ];

  if (isDir.value) {
    list.push({
      key: 'type',
      label: t('Type'),
      value: meta?.type || t('Folder'),
    });
  } else {
    list.push({ key: 'ext', label: t('Extension'), value: fileExt.value });
    list.push({
      key: 'type',
      label: t('Type'),
      value: meta?.type || item.mime || t('File'),
    });
  }

  const size = isDir.value
    ? props.stats.size
    : (item.size ?? null);
  list.push({
    key: 'size',
    label: t('Size'),
    value: size != null ? formatBytes(size) : '—',
  });

  const modified = meta?.modified ?? item.modified;
  if (modified) {
    list.push({ key: 'modified', label: t('Modified'), value: formatDateTime(modified) });
  }
  const created = meta?.created ?? item.created;
  if (created) {
    list.push({ key: 'created', label: t('Created'), value: formatDateTime(created) });
  }

  list.push({
    key: 'permissions',
    label: t('Permissions'),
    value: meta?.permissions || item.permissions || '—',
  });
  list.push({
    key: 'etag',
    label: 'ETag',
    value: meta?.etag || item.etag || '—',
  });

  const quotaAvailable = meta?.quotaAvailable ?? item.quotaAvailable;
  if (quotaAvailable != null) {
    list.push({ key: 'quota-free', label: t('Free space'), value: formatBytes(quotaAvailable) });
  }
  const quotaUsed = meta?.quotaUsed ?? item.quotaUsed;
  if (quotaUsed != null) {
    list.push({ key: 'quota-used', label: t('Quota used'), value: formatBytes(quotaUsed) });
  }

  for (const row of props.extras || []) {
    list.push({ key: `extra-${row.key}`, label: row.label, value: row.value });
  }

  list.push({
    key: 'path',
    label: t('Path'),
    value: props.serverLabel
      ? `${props.serverLabel} · ${item.path}`
      : item.path,
  });

  if (isDir.value) {
    list.push({ key: 'folders', label: t('Folders'), value: String(props.stats.folders) });
    list.push({ key: 'files', label: t('Files'), value: String(props.stats.files) });
  }

  return list;
});

function goPrev() {
  if (!hasPrev.value) return;
  emit('navigate', siblings.value[currentIndex.value - 1]!);
}
function goNext() {
  if (!hasNext.value) return;
  emit('navigate', siblings.value[currentIndex.value + 1]!);
}
</script>

<template>
  <InfoSheet
    :open="open"
    :title="item?.name || ''"
    :subtitle="t('Properties')"
    :busy="busy"
    sheet-class="props-sheet"
    :show-nav="showNav"
    :has-prev="hasPrev"
    :has-next="hasNext"
    @close="emit('close')"
    @prev="goPrev"
    @next="goNext"
  >
    <dl class="preview-meta" :data-i18n="locale">
      <div v-for="row in rows" :key="row.key" class="preview-meta-row">
        <dt>{{ row.label }}</dt>
        <dd>{{ row.value }}</dd>
      </div>
    </dl>
  </InfoSheet>
</template>
