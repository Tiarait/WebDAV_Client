import { computed, onUnmounted, ref, shallowRef, watch, type Ref } from 'vue';
import type { DavClient, DavResource } from '@webdav-client/core';
import { formatBytes } from '@webdav-client/core';
import type { Platform } from '@webdav-client/platform-api';
import {
  archiveSummaryStatus,
  archiveSummaryToMetaRows,
  type ArchiveMetaRow,
  type ArchiveSummary,
} from '../archive/archiveMeta.js';
import { isBrowsableArchive } from '../archive/formatDetect.js';
import { archiveErrorMessage } from '../archive/rangeFetch.js';
import { peekArchiveTree } from '../archive/peekTree.js';
import type { ArchiveTreeDir, ArchiveTreeFile } from '../archive/tree.js';
import { t } from '../i18n/index.js';

export interface ArchiveTreeRow {
  key: string;
  name: string;
  path: string;
  depth: number;
  isDir: boolean;
  size: number | null;
  expanded: boolean;
  hasChildren: boolean;
  /** Ancestor levels that still continue (draw a vertical rail). */
  guides: boolean[];
  /** Last sibling at this depth — elbow vs tee. */
  isLast: boolean;
}

function collectRows(
  node: ArchiveTreeDir,
  depth: number,
  expanded: Set<string>,
  out: ArchiveTreeRow[],
  parentGuides: boolean[] = [],
) {
  const dirs = [...node.children.values()].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
  );
  const files = [...node.files].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
  );
  const total = dirs.length + files.length;
  let index = 0;

  for (const dir of dirs) {
    const isLast = index === total - 1;
    const hasChildren = dir.children.size > 0 || dir.files.length > 0;
    const isOpen = expanded.has(dir.path);
    out.push({
      key: `d:${dir.path}`,
      name: dir.name,
      path: dir.path,
      depth,
      isDir: true,
      size: null,
      expanded: isOpen,
      hasChildren,
      guides: parentGuides,
      isLast,
    });
    if (isOpen && hasChildren) {
      collectRows(dir, depth + 1, expanded, out, [...parentGuides, !isLast]);
    }
    index += 1;
  }
  for (const file of files) {
    const isLast = index === total - 1;
    out.push({
      ...fileRow(file, depth),
      guides: parentGuides,
      isLast,
    });
    index += 1;
  }
}

function fileRow(file: ArchiveTreeFile, depth: number): Omit<ArchiveTreeRow, 'guides' | 'isLast'> {
  return {
    key: `f:${file.path}`,
    name: file.name,
    path: file.path,
    depth,
    isDir: false,
    size: file.size,
    expanded: false,
    hasChildren: false,
  };
}

/**
 * Lazy archive listing for the preview sheet (expandable tree).
 * Aborts when the preview item changes or the sheet closes.
 */
export function useArchivePreviewTree(opts: {
  open: Ref<boolean> | (() => boolean);
  item: Ref<DavResource | null> | (() => DavResource | null);
  client: Ref<DavClient | null> | (() => DavClient | null);
  platform: Ref<Platform | null> | (() => Platform | null);
  /** Inside an already-open archive — skip peek. */
  blobLoader?: Ref<unknown> | (() => unknown);
}) {
  const loading = ref(false);
  const error = ref<string | null>(null);
  const tree = shallowRef<ArchiveTreeDir | null>(null);
  const summary = shallowRef<ArchiveSummary | null>(null);
  const expanded = ref<Set<string>>(new Set());
  const ranged = ref(false);
  let abort: AbortController | null = null;
  let closer: (() => Promise<void>) | null = null;

  const active = computed(() => {
    const item = typeof opts.item === 'function' ? opts.item() : opts.item.value;
    const open = typeof opts.open === 'function' ? opts.open() : opts.open.value;
    const blobLoader =
      opts.blobLoader == null
        ? null
        : typeof opts.blobLoader === 'function'
          ? opts.blobLoader()
          : opts.blobLoader.value;
    if (!open || !item || item.isDir || blobLoader) return false;
    return isBrowsableArchive(item.name);
  });

  const rows = computed(() => {
    if (!tree.value) return [] as ArchiveTreeRow[];
    const out: ArchiveTreeRow[] = [];
    collectRows(tree.value, 0, expanded.value, out);
    return out;
  });

  const metaRows = computed((): ArchiveMetaRow[] =>
    summary.value ? archiveSummaryToMetaRows(summary.value) : [],
  );

  async function clear() {
    abort?.abort();
    abort = null;
    const prev = closer;
    closer = null;
    tree.value = null;
    summary.value = null;
    error.value = null;
    loading.value = false;
    expanded.value = new Set();
    ranged.value = false;
    if (prev) await prev().catch(() => {});
  }

  function toggle(path: string) {
    const next = new Set(expanded.value);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    expanded.value = next;
  }

  async function load() {
    await clear();
    if (!active.value) return;
    const item = typeof opts.item === 'function' ? opts.item() : opts.item.value;
    const client =
      typeof opts.client === 'function' ? opts.client() : opts.client.value;
    const platform =
      typeof opts.platform === 'function' ? opts.platform() : opts.platform.value;
    if (!item || !client) return;

    const ac = new AbortController();
    abort = ac;
    loading.value = true;
    try {
      const prepared = client.prepareGet(item.path);
      const remote = platform?.adaptBrowserDavRequest
        ? platform.adaptBrowserDavRequest(prepared.url, prepared.headers)
        : prepared;
      const peek = await peekArchiveTree(client, item, { remote, signal: ac.signal });
      if (ac.signal.aborted) {
        await peek.close().catch(() => {});
        return;
      }
      closer = peek.close;
      tree.value = peek.tree;
      summary.value = peek.summary;
      ranged.value = peek.ranged;
      // Expand first level of folders for a useful first look.
      const top = [...peek.tree.children.values()].slice(0, 12).map((d) => d.path);
      expanded.value = new Set(top);
    } catch (e) {
      if (ac.signal.aborted) return;
      error.value = archiveErrorMessage(e) || t('Failed to read archive.');
    } finally {
      if (abort === ac) abort = null;
      if (!ac.signal.aborted) loading.value = false;
    }
  }

  const statusText = computed(() => {
    if (loading.value) return t('Loading…');
    if (error.value) return error.value;
    if (!summary.value) return '';
    return archiveSummaryStatus(summary.value);
  });

  function formatSize(size: number | null): string {
    return size != null ? formatBytes(size) : '';
  }

  watch(
    () => {
      const item = typeof opts.item === 'function' ? opts.item() : opts.item.value;
      const open = typeof opts.open === 'function' ? opts.open() : opts.open.value;
      return `${open ? 1 : 0}\0${item?.path || ''}\0${active.value ? 1 : 0}`;
    },
    () => {
      void load();
    },
    { immediate: true },
  );

  onUnmounted(() => {
    void clear();
  });

  return {
    active,
    loading,
    error,
    rows,
    summary,
    metaRows,
    ranged,
    statusText,
    toggle,
    formatSize,
    reload: load,
    clear,
  };
}
