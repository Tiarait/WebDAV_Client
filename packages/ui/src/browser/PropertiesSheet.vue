<script setup lang="ts">
import { computed } from 'vue';
import type { DavResource } from '@webdav-client/core';
import type {
  FolderPropsMeta,
  FolderPropsStats,
  PropsExtraRow,
} from '../composables/shell/useItemExtras.js';
import { commonParentPath } from '../dav/paths.js';
import { formatBytes, formatDateTime } from '../format.js';
import { t, useI18n } from '../i18n/index.js';
import InfoSheet from './InfoSheet.vue';

const { locale } = useI18n();

const props = defineProps<{
  open: boolean;
  item: DavResource | null;
  /** Multi-select list; length > 1 enables aggregate properties. */
  selection?: DavResource[];
  meta: FolderPropsMeta | null;
  stats: FolderPropsStats;
  extras?: PropsExtraRow[];
  busy: boolean;
  /** Listing siblings for ←/→ navigation (same idea as preview sheet). */
  items?: DavResource[];
}>();

const emit = defineEmits<{
  close: [];
  navigate: [item: DavResource];
}>();

interface PropsRow {
  key: string;
  label: string;
  value: string;
}

const selectionList = computed(() => {
  if (props.selection && props.selection.length > 0) return props.selection;
  return props.item ? [props.item] : [];
});

const isMulti = computed(() => selectionList.value.length > 1);
const isDir = computed(() => !!props.item?.isDir && !isMulti.value);

const siblings = computed(() => (isMulti.value ? [] : props.items || []));
const currentIndex = computed(() => {
  if (!props.item || isMulti.value) return -1;
  return siblings.value.findIndex((i) => i.path === props.item!.path);
});
const hasPrev = computed(() => currentIndex.value > 0);
const hasNext = computed(
  () => currentIndex.value >= 0 && currentIndex.value < siblings.value.length - 1,
);
const showNav = computed(() => !isMulti.value && siblings.value.length > 1);

const sheetTitle = computed(() => {
  if (isMulti.value) return t('%d items', selectionList.value.length);
  return props.item?.name || '';
});

const fileExt = computed(() => {
  const name = props.item?.name || '';
  const i = name.lastIndexOf('.');
  return i > 0 ? `.${name.slice(i + 1).toLowerCase()}` : '—';
});

const topFolders = computed(
  () => selectionList.value.filter((i) => i.isDir).length,
);
const topFiles = computed(
  () => selectionList.value.filter((i) => !i.isDir).length,
);

const multiTypeLabel = computed(() => {
  const folders = topFolders.value;
  const files = topFiles.value;
  if (folders && files) return t('Multiple types');
  if (folders) return folders === 1 ? t('Folder') : t('%d folders', folders);
  if (files) return files === 1 ? t('File') : t('%d files', files);
  return t('Multiple types');
});

/** Same as preview sheet: absolute URL when known, else DAV path. */
function pathDisplayFor(item: DavResource | null | undefined, path: string): string {
  if (item?.href) {
    try {
      const origin = new URL(item.href).origin;
      const p = path.startsWith('/') ? path : `/${path}`;
      return `${origin}${p}`;
    } catch {
      return item.href;
    }
  }
  return path || '/';
}

function statsValue(n: number): string {
  if (props.busy && n === 0) return '…';
  return String(n);
}

const rows = computed((): PropsRow[] => {
  if (isMulti.value) {
    const loc = commonParentPath(selectionList.value.map((i) => i.path)) || '/';
    const list: PropsRow[] = [
      { key: 'type', label: t('Type'), value: multiTypeLabel.value },
      {
        key: 'size',
        label: t('Size'),
        value:
          props.stats.size > 0
            ? formatBytes(props.stats.size)
            : props.busy
              ? '…'
              : '—',
      },
      {
        key: 'folders',
        label: t('Folders'),
        value: statsValue(props.stats.folders),
      },
      {
        key: 'files',
        label: t('Files'),
        value: statsValue(props.stats.files),
      },
      {
        key: 'path',
        label: t('Path'),
        value: pathDisplayFor(selectionList.value[0], loc),
      },
    ];
    return list;
  }

  const item = props.item;
  if (!item) return [];
  const meta = props.meta;
  const list: PropsRow[] = [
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

  // Dir PROPFIND size is often 0 when quota/contentlength is off — don't show "0 B".
  const size = isDir.value
    ? props.stats.size > 0
      ? props.stats.size
      : item.size != null && item.size > 0
        ? item.size
        : null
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
  // Many servers echo mtime as creationtime (or only differ by seconds the UI hides).
  // Compare formatted labels so “same looking” times don’t show a redundant Created row.
  if (
    created &&
    (!modified || formatDateTime(created) !== formatDateTime(modified))
  ) {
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

  if (isDir.value) {
    list.push({
      key: 'folders',
      label: t('Folders'),
      value: statsValue(props.stats.folders),
    });
    list.push({
      key: 'files',
      label: t('Files'),
      value: statsValue(props.stats.files),
    });
  }

  // Match preview sheet: prefer absolute href (http://host/path).
  const pathValue = item.href || item.path || '/';
  list.push({
    key: 'path',
    label: t('Path'),
    value: pathValue,
  });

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
    :title="sheetTitle"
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
      <div
        v-for="row in rows"
        :key="row.key"
        class="preview-meta-row"
      >
        <dt>{{ row.label }}</dt>
        <dd>{{ row.value }}</dd>
      </div>
    </dl>
  </InfoSheet>
</template>
