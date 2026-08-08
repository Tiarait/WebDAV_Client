import { computed, ref } from 'vue';
import type { DavResource } from '@webdav-client/core';

export type SortOrder = 'name' | 'date' | 'size';
export type SortDir = 'asc' | 'desc';

const LS_ORDER = 'sort_order';
const LS_DIR = 'sort_dir';

function readOrder(): SortOrder {
  try {
    const v = localStorage.getItem(LS_ORDER);
    if (v === 'name' || v === 'date' || v === 'size') return v;
  } catch {
    /* ignore */
  }
  return 'date';
}

function readDir(): SortDir {
  try {
    const v = localStorage.getItem(LS_DIR);
    if (v === 'asc' || v === 'desc') return v;
  } catch {
    /* ignore */
  }
  return 'desc';
}

function cmpName(a: DavResource, b: DavResource): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}

function cmpDate(a: DavResource, b: DavResource): number {
  const ta = a.modified?.getTime() ?? 0;
  const tb = b.modified?.getTime() ?? 0;
  return ta - tb || cmpName(a, b);
}

function cmpSize(a: DavResource, b: DavResource): number {
  const sa = a.isDir ? -1 : (a.size ?? 0);
  const sb = b.isDir ? -1 : (b.size ?? 0);
  return sa - sb || cmpName(a, b);
}

/** Listing sort (name/date/size) — pred `sort_order` / `sort_dir` localStorage. */
export function useListingSort() {
  const order = ref<SortOrder>(readOrder());
  const dir = ref<SortDir>(readDir());

  function setSort(next: SortOrder) {
    if (order.value === next) {
      dir.value = dir.value === 'asc' ? 'desc' : 'asc';
    } else {
      order.value = next;
      // Newest first when switching to date; A→Z / small→large otherwise.
      dir.value = next === 'date' ? 'desc' : 'asc';
    }
    persist();
  }

  function persist() {
    try {
      localStorage.setItem(LS_ORDER, order.value);
      localStorage.setItem(LS_DIR, dir.value);
    } catch {
      /* ignore */
    }
  }

  function reset() {
    order.value = 'date';
    dir.value = 'desc';
    persist();
  }

  function apply(items: DavResource[]): DavResource[] {
    const cmp =
      order.value === 'date' ? cmpDate : order.value === 'size' ? cmpSize : cmpName;
    const dirs = items.filter((i) => i.isDir).sort(cmp);
    const files = items.filter((i) => !i.isDir).sort(cmp);
    if (dir.value === 'desc') {
      dirs.reverse();
      files.reverse();
    }
    return [...dirs, ...files];
  }

  const label = computed(() => order.value);

  return { order, dir, setSort, apply, label, reset };
}
