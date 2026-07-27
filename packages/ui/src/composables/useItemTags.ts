import { computed, ref, type Ref } from 'vue';

export type TagColor =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'purple'
  | 'gray';

export const TAG_PALETTE: {
  id: TagColor;
  hex: string;
  labelKey: string;
}[] = [
  { id: 'red', hex: '#ef4444', labelKey: 'Red' },
  { id: 'orange', hex: '#f97316', labelKey: 'Orange' },
  { id: 'yellow', hex: '#eab308', labelKey: 'Yellow' },
  { id: 'green', hex: '#22c55e', labelKey: 'Green' },
  { id: 'blue', hex: '#3b82f6', labelKey: 'Blue' },
  { id: 'purple', hex: '#a855f7', labelKey: 'Purple' },
  { id: 'gray', hex: '#94a3b8', labelKey: 'Gray' },
];

export interface TagEntry {
  serverId: string;
  path: string;
}

const LS_KEY = 'wd_item_tags';
const TAG_IDS = new Set(TAG_PALETTE.map((t) => t.id));

function normPath(path: string): string {
  try {
    return decodeURIComponent(String(path || '/').replace(/\/+$/, '') || '/') || '/';
  } catch {
    return String(path || '/').replace(/\/+$/, '') || '/';
  }
}

function isTagColor(v: unknown): v is TagColor {
  return typeof v === 'string' && TAG_IDS.has(v as TagColor);
}

export { isTagColor };

function readAll(): Record<string, Record<string, TagColor>> {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, Record<string, TagColor>> = {};
    for (const [serverId, map] of Object.entries(parsed)) {
      if (!map || typeof map !== 'object') continue;
      const tags: Record<string, TagColor> = {};
      for (const [path, color] of Object.entries(map as Record<string, unknown>)) {
        if (isTagColor(color)) tags[normPath(path)] = color;
      }
      out[serverId] = tags;
    }
    return out;
  } catch {
    return {};
  }
}

function writeAll(store: Record<string, Record<string, TagColor>>) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(store));
  } catch {
    /* ignore */
  }
}

export function tagHex(color: TagColor | null | undefined): string | null {
  if (!color) return null;
  return TAG_PALETTE.find((t) => t.id === color)?.hex ?? null;
}

/**
 * Local color tags (path metadata). Stored per serverId, but UI aggregates
 * across saved servers — Finder-style “all mounted volumes”.
 */
export function useItemTags(activeServerId: Ref<string | null>) {
  const store = ref<Record<string, Record<string, TagColor>>>(readAll());

  const revision = computed(() => {
    void store.value;
    void activeServerId.value;
    return store.value;
  });

  function persist() {
    writeAll(store.value);
  }

  function get(path: string, serverId = activeServerId.value): TagColor | null {
    if (!serverId) return null;
    return store.value[serverId]?.[normPath(path)] ?? null;
  }

  function set(
    path: string,
    color: TagColor | null,
    serverId = activeServerId.value,
  ) {
    if (!serverId) return;
    const key = normPath(path);
    const map = { ...(store.value[serverId] ?? {}) };
    if (color) map[key] = color;
    else delete map[key];
    store.value = { ...store.value, [serverId]: map };
    persist();
  }

  /** Tagged paths on one server. */
  function pathsFor(
    color: TagColor,
    serverId = activeServerId.value,
  ): string[] {
    if (!serverId) return [];
    const map = store.value[serverId] ?? {};
    return Object.entries(map)
      .filter(([, c]) => c === color)
      .map(([p]) => p);
  }

  /**
   * All tagged paths for a color on the given servers (saved = “mounted”).
   * Omits orphan serverIds no longer in the list.
   */
  function entriesFor(color: TagColor, serverIds: string[]): TagEntry[] {
    const known = new Set(serverIds);
    const out: TagEntry[] = [];
    for (const [serverId, map] of Object.entries(store.value)) {
      if (!known.has(serverId)) continue;
      for (const [path, c] of Object.entries(map)) {
        if (c === color) out.push({ serverId, path });
      }
    }
    return out;
  }

  function countFor(color: TagColor, serverIds?: string[]): number {
    if (serverIds) return entriesFor(color, serverIds).length;
    const id = activeServerId.value;
    return id ? pathsFor(color, id).length : 0;
  }

  function purgeServer(serverId: string) {
    if (!(serverId in store.value)) return;
    const next = { ...store.value };
    delete next[serverId];
    store.value = next;
    persist();
  }

  function exportAll(): Record<string, Record<string, TagColor>> {
    return JSON.parse(JSON.stringify(store.value)) as Record<
      string,
      Record<string, TagColor>
    >;
  }

  function importAll(data: unknown) {
    if (!data || typeof data !== 'object') return;
    const merged: Record<string, Record<string, TagColor>> = {};
    for (const [serverId, map] of Object.entries(data as Record<string, unknown>)) {
      if (!map || typeof map !== 'object') continue;
      const tags: Record<string, TagColor> = {};
      for (const [path, color] of Object.entries(map as Record<string, unknown>)) {
        if (isTagColor(color)) tags[normPath(path)] = color;
      }
      merged[serverId] = tags;
    }
    store.value = merged;
    persist();
  }

  return {
    revision,
    get,
    set,
    pathsFor,
    entriesFor,
    countFor,
    purgeServer,
    exportAll,
    importAll,
    palette: TAG_PALETTE,
  };
}
