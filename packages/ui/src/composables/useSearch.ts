import { computed, ref, shallowRef, watch } from 'vue';
import type { DavClient, DavResource } from '@webdav-client/core';
import { t } from '../i18n/index.js';
import { compileSearchPattern, nameMatches } from '../search/compilePattern.js';
import { ensureDirSlash } from '../tree/types.js';

const DEBOUNCE_MS = 280;
const CRAWL_CONCURRENCY = 5;

export type SearchScope = 'current' | 'all';

function sortResults(items: DavResource[]): DavResource[] {
  const dirs = items.filter((i) => i.isDir);
  const files = items.filter((i) => !i.isDir);
  const cmp = (a: DavResource, b: DavResource) => a.name.localeCompare(b.name);
  return [...dirs.sort(cmp), ...files.sort(cmp)];
}

function readScope(): SearchScope {
  try {
    const s = localStorage.getItem('search_scope');
    if (s === 'all' || s === 'current') return s;
  } catch {
    /* ignore */
  }
  return 'current';
}

export function useSearch() {
  const active = ref(false);
  const query = ref('');
  const scope = ref<SearchScope>(readScope());
  const searching = ref(false);
  const stopped = ref(false);
  const foldersScanned = ref(0);
  const results = shallowRef<DavResource[]>([]);
  const status = ref('');
  let runId = 0;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let client: DavClient | null = null;
  /** Folder the user is viewing — crawl root for scope `current`. */
  let currentPath = '/';
  /** Optional seed for instant matches while the first PROPFIND is in flight. */
  let currentItems: DavResource[] = [];

  watch(active, (on) => {
    document.body.classList.toggle('wd-search-mode', on);
  });

  function configure(opts: {
    client: DavClient;
    path: string;
    items: DavResource[];
  }) {
    client = opts.client;
    currentPath = opts.path;
    currentItems = opts.items;
  }

  function enter() {
    active.value = true;
    query.value = '';
    results.value = [];
    status.value = '';
    searching.value = false;
    stopped.value = false;
  }

  function exit() {
    if (debounceTimer) clearTimeout(debounceTimer);
    runId += 1;
    active.value = false;
    searching.value = false;
    query.value = '';
    results.value = [];
    status.value = '';
  }

  function toggleScope() {
    scope.value = scope.value === 'all' ? 'current' : 'all';
    try {
      localStorage.setItem('search_scope', scope.value);
    } catch {
      /* ignore */
    }
    schedule();
  }

  function setQuery(q: string) {
    query.value = q;
    schedule();
  }

  function schedule() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => void runNow(), DEBOUNCE_MS);
  }

  function stop() {
    stopped.value = true;
    searching.value = false;
    status.value = results.value.length
      ? t('Found %d items (stopped)', results.value.length)
      : t('Search stopped');
  }

  /**
   * Crawl root:
   * - `current` — this folder + all subfolders (parallel workers)
   * - `all` — entire server from `/` (parallel workers)
   * Matches legacy `/client/` search.js behaviour.
   */
  function crawlRoot(): string {
    if (scope.value === 'all') return '/';
    return ensureDirSlash(currentPath || '/');
  }

  async function runNow() {
    if (!active.value || !client) return;
    const pattern = compileSearchPattern(query.value);
    if (!pattern) {
      results.value = [];
      status.value = query.value.trim() ? t('Invalid pattern') : '';
      searching.value = false;
      return;
    }

    const id = ++runId;
    stopped.value = false;
    searching.value = true;
    foldersScanned.value = 0;

    const found: DavResource[] = [];
    const seen = new Set<string>();
    const visited = new Set<string>();
    const queue = [crawlRoot()];

    const push = (item: DavResource) => {
      if (seen.has(item.path)) return;
      seen.add(item.path);
      found.push(item);
    };

    // Instant hits from the already-loaded listing (same folder as crawl start
    // for `current`; harmless extra for `all` if path happens to match).
    if (scope.value === 'current') {
      for (const item of currentItems) {
        if (nameMatches(item.name, pattern)) push(item);
      }
      results.value = sortResults(found.slice());
    } else {
      results.value = [];
    }

    status.value = found.length
      ? t('Found %d · scanning %d folders', found.length, 0)
      : t('Searching…');

    const workers = Array.from({ length: CRAWL_CONCURRENCY }, async () => {
      while (queue.length && id === runId && !stopped.value) {
        const folder = queue.shift();
        if (!folder || visited.has(folder)) continue;
        visited.add(folder);
        foldersScanned.value += 1;

        let listing;
        try {
          listing = await client!.list(folder, 1);
        } catch {
          continue;
        }
        if (id !== runId || stopped.value) return;

        for (const item of listing.items) {
          if (item.isDir) {
            const sub = ensureDirSlash(item.path);
            if (!visited.has(sub)) queue.push(sub);
          }
          if (nameMatches(item.name, pattern)) push(item);
        }

        results.value = sortResults(found.slice());
        status.value = found.length
          ? t('Found %d · scanning %d folders', found.length, foldersScanned.value)
          : t('Searching… %d folders', foldersScanned.value);
      }
    });

    await Promise.all(workers);
    if (id !== runId) return;
    searching.value = false;
    results.value = sortResults(found);
    if (stopped.value) {
      status.value = found.length
        ? t('Found %d items (stopped)', found.length)
        : t('Search stopped');
    } else if (!found.length) status.value = t('No results');
    else status.value = t('Found %d items', found.length);
  }

  const displayItems = computed(() => (active.value ? results.value : null));

  return {
    active,
    query,
    scope,
    searching,
    stopped,
    foldersScanned,
    results,
    status,
    displayItems,
    configure,
    enter,
    exit,
    toggleScope,
    setQuery,
    schedule,
    stop,
    runNow,
  };
}
