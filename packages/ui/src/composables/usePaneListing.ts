import { computed, ref } from 'vue';
import {
  joinPath,
  pathParent,
  type DavClient,
  type DavResource,
} from '@webdav-client/core';
import { errorMessage } from '../format.js';
import { t } from '../i18n/index.js';
import { fetchListing } from '../dav/fetchListing.js';
import {
  getCachedListing,
  setCachedListing,
} from '../dav/listingCache.js';

/**
 * Independent folder listing for a dual-pane column.
 * Shares a DavClient with the primary session; owns its own path/items/busy.
 */
export function usePaneListing(getClient: () => DavClient | null) {
  const path = ref('/');
  const items = ref<DavResource[]>([]);
  const folderSelf = ref<DavResource | null>(null);
  const error = ref<string | null>(null);
  const busy = ref(false);
  let listAbort: AbortController | null = null;

  async function refresh(nextPath: string, opts?: { force?: boolean }) {
    const client = getClient();
    if (!client) {
      error.value = t('Source server is unavailable.');
      return;
    }
    listAbort?.abort();
    const ac = new AbortController();
    listAbort = ac;

    const cached =
      !opts?.force ? getCachedListing(client.baseUrl, nextPath) : null;
    if (cached) {
      path.value = cached.path;
      items.value = cached.items;
      folderSelf.value = cached.self;
      busy.value = false;
    } else {
      busy.value = true;
    }
    error.value = null;
    try {
      const listing = await fetchListing(client, nextPath, {
        signal: ac.signal,
        cached,
        force: opts?.force,
      });
      if (ac.signal.aborted) return;
      path.value = listing.path;
      items.value = listing.items;
      folderSelf.value = listing.self;
      setCachedListing(client.baseUrl, listing);
    } catch (e) {
      if (ac.signal.aborted) return;
      const name = e instanceof Error ? e.name : '';
      if (name === 'AbortError') return;
      error.value = errorMessage(e);
    } finally {
      if (listAbort === ac) {
        busy.value = false;
        listAbort = null;
      }
    }
  }

  async function openPath(nextPath: string) {
    await refresh(nextPath);
  }

  async function reload() {
    await refresh(path.value, { force: true });
  }

  function reset(toPath = '/') {
    listAbort?.abort();
    listAbort = null;
    path.value = toPath;
    items.value = [];
    folderSelf.value = null;
    error.value = null;
    busy.value = false;
  }

  async function mkdir(name: string) {
    const client = getClient();
    if (!client || !name.trim()) return;
    busy.value = true;
    error.value = null;
    try {
      await client.mkcol(joinPath(path.value, name.trim()));
      await refresh(path.value, { force: true });
    } catch (e) {
      error.value = errorMessage(e);
      busy.value = false;
    }
  }

  async function mkfile(name: string) {
    const client = getClient();
    if (!client || !name.trim()) return;
    busy.value = true;
    error.value = null;
    try {
      await client.put(joinPath(path.value, name.trim()), new Blob([]), {
        contentType: 'application/octet-stream',
        overwrite: false,
      });
      await refresh(path.value, { force: true });
    } catch (e) {
      error.value = errorMessage(e);
      busy.value = false;
    }
  }

  return {
    path,
    items,
    folderSelf,
    error,
    busy,
    parentPath: computed(() => pathParent(path.value)),
    openPath,
    reload,
    reset,
    mkdir,
    mkfile,
  };
}
