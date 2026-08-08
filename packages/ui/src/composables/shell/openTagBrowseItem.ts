import type { DavResource } from '@webdav-client/core';
import type { useArchiveIntegration } from './useArchiveIntegration.js';
import type { useDavSession } from '../useDavSession.js';
import type { useServersRegistry } from '../useServersRegistry.js';
import type { useTagBrowse } from '../useTagBrowse.js';
import type { useServerConnect } from './useServerConnect.js';
import type { DualPane } from './useDualPane.js';

export interface OpenTagBrowseItemDeps {
  dav: ReturnType<typeof useDavSession>;
  servers: ReturnType<typeof useServersRegistry>;
  tagBrowse: ReturnType<typeof useTagBrowse>;
  archiveIntegration: ReturnType<typeof useArchiveIntegration>;
  serverConnect: ReturnType<typeof useServerConnect>;
  dual: Pick<
    DualPane,
    | 'pathSync'
    | 'withPathSyncLock'
    | 'secondaryServerId'
    | 'applySecondaryLocation'
    | 'mirrorLocationFrom'
    | 'secondary'
  >;
  exitTagBrowseAll: () => void;
  dismissTagBrowseOn: (pane: 'a' | 'b') => void;
  pathParentOf: (path: string) => string;
}

/** Open a tag-browse hit; switch server when the item lives on another mount. */
export function createOpenTagBrowseItem(deps: OpenTagBrowseItemDeps) {
  const {
    dav,
    servers,
    tagBrowse,
    archiveIntegration,
    serverConnect,
    dual,
    exitTagBrowseAll,
    dismissTagBrowseOn,
    pathParentOf,
  } = deps;
  const {
    pathSync,
    withPathSyncLock,
    secondaryServerId,
    applySecondaryLocation,
    mirrorLocationFrom,
    secondary,
  } = dual;

  return async function openTagBrowseItem(
    item: DavResource,
    pane: 'a' | 'b' = 'a',
  ): Promise<void> {
    const meta = tagBrowse.metaFor(item);
    const serverId =
      meta?.serverId ??
      (pane === 'b' ? secondaryServerId.value : servers.activeId.value);
    if (pathSync.value) {
      exitTagBrowseAll();
    } else {
      dismissTagBrowseOn(pane);
    }
    if (!serverId) return;

    if (pane === 'b' && !pathSync.value) {
      const targetPath = item.isDir ? item.path : pathParentOf(item.path);
      await withPathSyncLock(async () => {
        await applySecondaryLocation(serverId, targetPath);
      });
      if (!item.isDir) {
        const found =
          secondary.items.value.find((i) => i.path === item.path) ?? item;
        archiveIntegration.onItemActivate(found);
      }
      return;
    }

    if (serverId !== servers.activeId.value || !dav.session.value) {
      const targetPath = item.isDir ? item.path : pathParentOf(item.path);
      await serverConnect.onActivateServer(serverId, { path: targetPath });
      if (!dav.session.value) return;
      if (!item.isDir) {
        const found =
          dav.items.value.find((i) => i.path === item.path) ?? item;
        archiveIntegration.onItemActivate(found);
      }
      if (pathSync.value) await mirrorLocationFrom('a');
      return;
    }
    if (item.isDir) await archiveIntegration.navigate(item.path);
    else archiveIntegration.onItemActivate(item);
    if (pathSync.value) await mirrorLocationFrom('a');
  };
}

export type OpenTagBrowseItem = ReturnType<typeof createOpenTagBrowseItem>;
