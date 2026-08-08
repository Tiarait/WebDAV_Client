import { watch, type Ref } from 'vue';
import type { useArchiveBrowser } from '../useArchiveBrowser.js';
import type { useDavSession } from '../useDavSession.js';
import type { useSelection } from '../useSelection.js';
import type { useServersRegistry } from '../useServersRegistry.js';
import type { useSidebar } from '../useSidebar.js';
import type { useTagBrowse } from '../useTagBrowse.js';
import type { useServerConnect } from './useServerConnect.js';
import type { useArchiveIntegration } from './useArchiveIntegration.js';
import {
  davMountPathname,
  findServerByHost,
  formatLocationHash,
  formatSettingsLocationHash,
  formatTagLocationHash,
  locationHashHref,
  parseLocationHash,
  promotePathnameToHash,
} from '../locationHash.js';
import { hostLabel } from '../useServersRegistry.js';
import type { SettingsCategory } from '../../browser/settingsCategories.js';
import type { Platform } from '@webdav-client/platform-api';

type Dav = ReturnType<typeof useDavSession>;
type Servers = ReturnType<typeof useServersRegistry>;
type TagBrowse = ReturnType<typeof useTagBrowse>;
type Archive = ReturnType<typeof useArchiveBrowser>;
type ArchiveIntegration = ReturnType<typeof useArchiveIntegration>;
type ServerConnect = ReturnType<typeof useServerConnect>;
type Selection = ReturnType<typeof useSelection>;
type Sidebar = ReturnType<typeof useSidebar>;

function hashAlreadyShowing(next: string, mount: string): boolean {
  const mountKey = (mount || '/').replace(/\/+$/, '') || '/';
  const pathKey = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
  return window.location.hash === next && pathKey === mountKey;
}

function setHash(next: string, mode: 'push' | 'replace', mount: string) {
  if (hashAlreadyShowing(next, mount)) return;
  const href = locationHashHref(next, mount);
  if (mode === 'push') history.pushState(null, '', href);
  else history.replaceState(null, '', href);
}

/** Settings/tag category-only tweaks stay on one history entry. */
function preferReplaceHash(from: string, to: string): boolean {
  const settings = (h: string) => /^#\/settings(\/|$)/.test(h);
  const tag = (h: string) => /^#\/tags(\/|$)/.test(h);
  if (settings(from) && settings(to)) return true;
  if (tag(from) && tag(to)) return true;
  return false;
}

/**
 * Keep `location.hash` in sync with browsing state and apply deep links.
 * Folder / server / overlay navigations use `pushState` so browser Back works.
 */
export function useLocationHashRouting(opts: {
  platform: Platform;
  dav: Dav;
  servers: Servers;
  archive: Archive;
  archiveIntegration: ArchiveIntegration;
  serverConnect: ServerConnect;
  tagBrowse: TagBrowse;
  selection: Selection;
  sidebar: Sidebar;
  overlay: Ref<'none' | 'settings'>;
  settingsCategory: Ref<SettingsCategory>;
  showingTree: Ref<boolean>;
  sessionRestoring: Ref<boolean>;
  openTagFilter: (color: import('../useItemTags.js').TagColor) => Promise<void>;
}) {
  const {
    platform,
    dav,
    servers,
    archive,
    archiveIntegration,
    serverConnect,
    tagBrowse,
    selection,
    sidebar,
    overlay,
    settingsCategory,
    showingTree,
    sessionRestoring,
    openTagFilter,
  } = opts;

  const mountOf = () => davMountPathname(platform.config.davBaseUrl);

  /** Avoid echo loops when we apply a hash ourselves. */
  let applyingHash = false;

  function isApplyingHash() {
    return applyingHash;
  }

  /**
   * @param mode `push` — user navigation (default from watch).
   *   `replace` — boot / Back-Forward sync echo (do not grow the stack).
   */
  function writeLocationHash(mode: 'push' | 'replace' = 'push') {
    if (applyingHash || typeof window === 'undefined') return;
    // Boot connects to a server before opening `#/tags/…` — don't rewrite the
    // URL to `#/host/` in between (visible flash in the address bar).
    if (sessionRestoring.value) return;

    const mount = mountOf();
    const write = (next: string) => {
      const resolved =
        mode === 'replace' || preferReplaceHash(window.location.hash, next)
          ? 'replace'
          : 'push';
      applyingHash = true;
      setHash(next, resolved, mount);
      applyingHash = false;
    };

    if (overlay.value === 'settings') {
      write(formatSettingsLocationHash(settingsCategory.value));
      return;
    }

    if (!dav.session.value) {
      // Drop settings hash when closing overlay without a session.
      if (/^#\/settings(\/|$)/.test(window.location.hash)) {
        write('#/');
      }
      return;
    }

    if (tagBrowse.active.value && tagBrowse.activeColor.value) {
      write(formatTagLocationHash(tagBrowse.activeColor.value));
      return;
    }

    const host =
      (servers.active.value ? hostLabel(servers.active.value.url) : null) ||
      hostLabel(dav.session.value.baseUrl);
    if (!host) return;
    const path = archive.open.value ? archive.displayPath.value : dav.path.value;
    // Archive virtual paths stay off the shareable hash for now.
    if (archive.open.value) return;
    write(formatLocationHash(host, path));
  }

  watch(
    () =>
      [
        servers.activeId.value,
        dav.path.value,
        !!dav.session.value,
        overlay.value,
        settingsCategory.value,
        archive.open.value,
        tagBrowse.active.value,
        tagBrowse.activeColor.value,
      ] as const,
    () => {
      writeLocationHash('push');
    },
  );

  function enterSettings(category: SettingsCategory = 'appearance') {
    selection.clear();
    settingsCategory.value = category;
    overlay.value = 'settings';
    showingTree.value = false;
    if (window.matchMedia('(min-width: 801px)').matches && !sidebar.expanded.value) {
      sidebar.toggleHamburger();
    }
  }

  async function applyLocationHash(hash = window.location.hash) {
    const mount = mountOf();
    const target = parseLocationHash(hash, servers.servers.value, {
      davMount: mount,
    });
    if (!target) return;

    applyingHash = true;
    try {
      if (target.settings) {
        enterSettings(target.settings);
        return;
      }
      if (overlay.value === 'settings') {
        overlay.value = 'none';
      }
      if (target.tag) {
        await openTagFilter(target.tag);
        return;
      }
      if (tagBrowse.active.value) tagBrowse.exit();
      if (target.host) {
        const rec = findServerByHost(servers.servers.value, target.host);
        if (rec) {
          await serverConnect.onActivateServer(rec.id, {
            silent: true,
            path: target.path,
          });
          return;
        }
      }
      if (dav.session.value) {
        if (target.path !== dav.path.value) {
          await archiveIntegration.navigate(target.path);
        }
        return;
      }
      const id = servers.activeId.value;
      if (id) {
        await serverConnect.onActivateServer(id, {
          silent: true,
          path: target.path,
        });
      }
    } finally {
      applyingHash = false;
      // Echo/normalize only — Back already created the history entry.
      writeLocationHash('replace');
    }
  }

  function openSettings() {
    enterSettings('appearance');
  }

  function closeOverlay() {
    overlay.value = 'none';
    sidebar.closeMobile();
  }

  function setSettingsCategory(id: SettingsCategory) {
    settingsCategory.value = id;
    // Mobile drawer covers settings content — close after picking a category.
    sidebar.closeMobile();
  }

  /** Re-run mount-aware pathname→hash normalize (boot, after config is known). */
  function normalizeLocationForMount() {
    return promotePathnameToHash({
      davBaseUrl: platform.config.davBaseUrl,
      uiBase: platform.config.uiBase,
    });
  }

  return {
    writeLocationHash,
    applyLocationHash,
    isApplyingHash,
    enterSettings,
    openSettings,
    closeOverlay,
    setSettingsCategory,
    normalizeLocationForMount,
  };
}
