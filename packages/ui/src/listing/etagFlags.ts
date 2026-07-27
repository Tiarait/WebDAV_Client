/**
 * Track last-seen ETags per folder in localStorage to flag files that changed
 * since the previous visit — port of pred's `listing-etags.js`.
 */
import { ref } from 'vue';

const MAX_FOLDERS = 48;

function storeKey(baseUrl: string): string {
  try {
    return `wd_etags_${btoa(unescape(encodeURIComponent(baseUrl))).replace(/=+/g, '')}`;
  } catch {
    return 'wd_etags';
  }
}

function readStore(key: string): Record<string, Record<string, string>> {
  try {
    return JSON.parse(localStorage.getItem(key) || '{}');
  } catch {
    return {};
  }
}

function writeStore(key: string, store: Record<string, Record<string, string>>): void {
  try {
    localStorage.setItem(key, JSON.stringify(store));
  } catch {
    /* storage unavailable or full — flags just won't persist */
  }
}

/** Drop oldest folders once the per-host store grows past `MAX_FOLDERS`. */
function pruneStore(
  store: Record<string, Record<string, string>>,
  keepKey: string,
): Record<string, Record<string, string>> {
  const keys = Object.keys(store);
  if (keys.length <= MAX_FOLDERS) return store;
  const rest = keys.filter((k) => k !== keepKey);
  rest.slice(0, rest.length - (MAX_FOLDERS - 1)).forEach((k) => delete store[k]);
  return store;
}

export interface EtagAware {
  path: string;
  isDir: boolean;
  etag: string | null;
}

/** Diff `items` against the last-seen ETags for `folderPath`, then persist the new snapshot. */
export function diffEtags(
  baseUrl: string,
  folderPath: string,
  items: EtagAware[],
): Set<string> {
  const key = storeKey(baseUrl);
  const store = pruneStore(readStore(key), folderPath);
  const prev = store[folderPath] ?? {};
  const next: Record<string, string> = {};
  const changed = new Set<string>();

  for (const item of items) {
    if (item.isDir || !item.etag) continue;
    if (prev[item.path] && prev[item.path] !== item.etag) changed.add(item.path);
    next[item.path] = item.etag;
  }

  store[folderPath] = next;
  writeStore(key, store);
  return changed;
}

/** Paths (in the currently displayed folder) whose ETag changed since last visit. */
export const changedPaths = ref<Set<string>>(new Set());

/** Recompute `changedPaths` for a freshly loaded folder listing. */
export function refreshEtagFlags(
  baseUrl: string | undefined,
  folderPath: string,
  items: EtagAware[],
): void {
  changedPaths.value = baseUrl ? diffEtags(baseUrl, folderPath, items) : new Set();
}
