import { computed, ref } from 'vue';
import type { DavResource } from '@webdav-client/core';

function itemKey(item: DavResource): string {
  return item.path;
}

export function useSelection() {
  const keys = ref(new Set<string>());
  const anchor = ref<string | null>(null);
  const count = computed(() => keys.value.size);
  const active = computed(() => count.value > 0);

  function clear() {
    keys.value = new Set();
    anchor.value = null;
  }

  function isSelected(item: DavResource): boolean {
    return keys.value.has(itemKey(item));
  }

  function setSelected(item: DavResource, on: boolean) {
    const next = new Set(keys.value);
    const k = itemKey(item);
    if (on) next.add(k);
    else next.delete(k);
    keys.value = next;
    anchor.value = k;
  }

  function toggle(item: DavResource) {
    setSelected(item, !isSelected(item));
  }

  function selectAll(items: DavResource[]) {
    keys.value = new Set(items.map(itemKey));
    anchor.value = items[0] ? itemKey(items[0]) : null;
  }

  /** Ctrl/meta toggle, Shift range, plain click toggles when already in selection mode. */
  function onItemClick(
    e: MouseEvent,
    item: DavResource,
    visibleItems: DavResource[],
  ): 'select' | 'open' {
    const k = itemKey(item);
    const multi = e.metaKey || e.ctrlKey;
    const range = e.shiftKey;

    if (range && anchor.value) {
      const start = visibleItems.findIndex((i) => itemKey(i) === anchor.value);
      const end = visibleItems.findIndex((i) => itemKey(i) === k);
      if (start >= 0 && end >= 0) {
        const [a, b] = start < end ? [start, end] : [end, start];
        const next = new Set(keys.value);
        for (let i = a; i <= b; i++) next.add(itemKey(visibleItems[i]!));
        keys.value = next;
        return 'select';
      }
    }

    if (multi) {
      toggle(item);
      return 'select';
    }

    if (active.value) {
      toggle(item);
      return 'select';
    }

    return 'open';
  }

  function selectedItems(items: DavResource[]): DavResource[] {
    return items.filter((i) => keys.value.has(itemKey(i)));
  }

  function selectMany(list: DavResource[], mode: 'replace' | 'add' = 'replace') {
    if (mode === 'replace') {
      keys.value = new Set(list.map(itemKey));
    } else {
      const next = new Set(keys.value);
      for (const item of list) next.add(itemKey(item));
      keys.value = next;
    }
    anchor.value = list[0] ? itemKey(list[0]) : null;
  }

  return {
    keys,
    anchor,
    count,
    active,
    clear,
    isSelected,
    setSelected,
    toggle,
    selectAll,
    selectMany,
    onItemClick,
    selectedItems,
  };
}
