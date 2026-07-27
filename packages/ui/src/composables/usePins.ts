import { computed, ref, type Ref } from 'vue';
import { pathKey } from '../tree/types.js';

export interface PinEntry {
  serverId: string;
  path: string;
  name: string;
}

type PinStore = Record<string, Array<{ path: string; name: string }>>;

const LS_KEY = 'wd_pins';
const LS_ORDER = 'wd_pins_order';

function pinKey(serverId: string, path: string): string {
  return `${serverId}\0${pathKey(path)}`;
}

function parsePinKey(key: string): { serverId: string; path: string } | null {
  const i = key.indexOf('\0');
  if (i <= 0) return null;
  return { serverId: key.slice(0, i), path: pathKey(key.slice(i + 1)) };
}

function folderName(path: string): string {
  const parts = path.replace(/\/+$/, '').split('/').filter(Boolean);
  return parts[parts.length - 1] || '/';
}

function readStore(): PinStore {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: PinStore = {};
    for (const [serverId, list] of Object.entries(parsed)) {
      if (!Array.isArray(list)) continue;
      out[serverId] = list
        .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object')
        .filter((p) => typeof p.path === 'string' && p.path)
        .map((p) => ({
          path: pathKey(String(p.path)),
          name:
            typeof p.name === 'string' && p.name.trim()
              ? p.name.trim()
              : folderName(String(p.path)),
        }));
    }
    return out;
  } catch {
    return {};
  }
}

function readOrder(): string[] {
  try {
    const raw = localStorage.getItem(LS_ORDER);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((k): k is string => typeof k === 'string' && k.includes('\0'));
  } catch {
    return [];
  }
}

function writeStore(store: PinStore) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(store));
  } catch {
    /* ignore */
  }
}

function writeOrder(order: string[]) {
  try {
    localStorage.setItem(LS_ORDER, JSON.stringify(order));
  } catch {
    /* ignore */
  }
}

/**
 * Pinned folders across all saved servers (Finder-style favorites).
 * Paths stay scoped by serverId; the sidebar lists every “mounted” server’s pins.
 */
export function usePins(
  activeServerId: Ref<string | null>,
  knownServerIds: Ref<string[]>,
) {
  const store = ref<PinStore>(readStore());
  const order = ref<string[]>(readOrder());

  function persist() {
    writeStore(store.value);
    writeOrder(order.value);
  }

  const pins = computed((): PinEntry[] => {
    const known = new Set(knownServerIds.value);
    const byKey = new Map<string, PinEntry>();
    for (const [serverId, list] of Object.entries(store.value)) {
      if (!known.has(serverId)) continue;
      for (const p of list) {
        byKey.set(pinKey(serverId, p.path), {
          serverId,
          path: p.path,
          name: p.name,
        });
      }
    }
    const out: PinEntry[] = [];
    const seen = new Set<string>();
    for (const key of order.value) {
      const pin = byKey.get(key);
      if (!pin) continue;
      out.push(pin);
      seen.add(key);
    }
    // Stable append: known server order, then each server’s stored order.
    for (const serverId of knownServerIds.value) {
      for (const p of store.value[serverId] ?? []) {
        const key = pinKey(serverId, p.path);
        if (seen.has(key)) continue;
        out.push({ serverId, path: p.path, name: p.name });
        seen.add(key);
      }
    }
    return out;
  });

  function isPinned(path: string, serverId = activeServerId.value): boolean {
    if (!serverId) return false;
    const key = pathKey(path);
    return (store.value[serverId] ?? []).some((p) => p.path === key);
  }

  function toggle(path: string, name?: string, serverId = activeServerId.value) {
    if (!serverId) return;
    const key = pathKey(path);
    const list = [...(store.value[serverId] ?? [])];
    const idx = list.findIndex((p) => p.path === key);
    const full = pinKey(serverId, key);
    if (idx >= 0) {
      list.splice(idx, 1);
      order.value = order.value.filter((k) => k !== full);
    } else {
      list.push({ path: key, name: name?.trim() || folderName(path) });
      order.value = [...order.value.filter((k) => k !== full), full];
    }
    store.value = { ...store.value, [serverId]: list };
    persist();
  }

  function unpin(path: string, serverId = activeServerId.value) {
    if (!serverId) return;
    const key = pathKey(path);
    const list = (store.value[serverId] ?? []).filter((p) => p.path !== key);
    store.value = { ...store.value, [serverId]: list };
    order.value = order.value.filter((k) => k !== pinKey(serverId, key));
    persist();
  }

  /** Global reorder from sidebar (keys are `serverId\\0path`). */
  function reorder(orderedKeys: string[]) {
    const known = new Set(knownServerIds.value);
    const nextOrder: string[] = [];
    const perServer: PinStore = {};
    for (const raw of orderedKeys) {
      const parsed = parsePinKey(raw);
      if (!parsed || !known.has(parsed.serverId)) continue;
      const key = pinKey(parsed.serverId, parsed.path);
      if (nextOrder.includes(key)) continue;
      const list = store.value[parsed.serverId] ?? [];
      const pin = list.find((p) => p.path === parsed.path);
      if (!pin) continue;
      nextOrder.push(key);
      (perServer[parsed.serverId] ??= []).push(pin);
    }
    // Keep any pins missing from the drag payload at the end (per server).
    for (const serverId of known) {
      for (const p of store.value[serverId] ?? []) {
        const key = pinKey(serverId, p.path);
        if (nextOrder.includes(key)) continue;
        nextOrder.push(key);
        (perServer[serverId] ??= []).push(p);
      }
    }
    store.value = { ...store.value, ...perServer };
    order.value = nextOrder;
    persist();
  }

  function purgeServer(serverId: string) {
    if (!(serverId in store.value) && !order.value.some((k) => k.startsWith(`${serverId}\0`))) {
      return;
    }
    const next = { ...store.value };
    delete next[serverId];
    store.value = next;
    order.value = order.value.filter((k) => !k.startsWith(`${serverId}\0`));
    persist();
  }

  function exportAll(): PinStore {
    return JSON.parse(JSON.stringify(store.value)) as PinStore;
  }

  function importAll(data: unknown) {
    if (!data || typeof data !== 'object') return;
    const merged: PinStore = {};
    for (const [serverId, list] of Object.entries(data as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      merged[serverId] = list
        .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object')
        .filter((p) => typeof p.path === 'string' && p.path)
        .map((p) => ({
          path: pathKey(String(p.path)),
          name:
            typeof p.name === 'string' && p.name.trim()
              ? p.name.trim()
              : folderName(String(p.path)),
        }));
    }
    store.value = merged;
    const nextOrder: string[] = [];
    for (const [serverId, list] of Object.entries(merged)) {
      for (const p of list) nextOrder.push(pinKey(serverId, p.path));
    }
    order.value = nextOrder;
    persist();
  }

  return {
    pins,
    isPinned,
    toggle,
    unpin,
    reorder,
    purgeServer,
    exportAll,
    importAll,
    pinKey,
  };
}
