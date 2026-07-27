import { computed, ref } from 'vue';
import {
  joinPath,
  pathParent,
  type DavClient,
  type DavResource,
} from '@webdav-client/core';
import { errorMessage } from '../format.js';
import { t } from '../i18n/index.js';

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

  async function refresh(nextPath: string) {
    const client = getClient();
    if (!client) {
      error.value = t('Source server is unavailable.');
      return;
    }
    busy.value = true;
    error.value = null;
    try {
      const listing = await client.list(nextPath, 1);
      path.value = listing.path;
      items.value = listing.items;
      folderSelf.value = listing.self;
    } catch (e) {
      error.value = errorMessage(e);
    } finally {
      busy.value = false;
    }
  }

  async function openPath(nextPath: string) {
    await refresh(nextPath);
  }

  async function reload() {
    await refresh(path.value);
  }

  function reset(toPath = '/') {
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
      await refresh(path.value);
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
      await refresh(path.value);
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
