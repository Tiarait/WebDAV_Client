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
  findServerByHost,
  formatLocationHash,
  formatSettingsLocationHash,
  formatTagLocationHash,
  parseLocationHash,
} from '../locationHash.js';
import { hostLabel } from '../useServersRegistry.js';
import type { SettingsCategory } from '../../browser/settingsCategories.js';

type Dav = ReturnType<typeof useDavSession>;
type Servers = ReturnType<typeof useServersRegistry>;
type TagBrowse = ReturnType<typeof useTagBrowse>;
type Archive = ReturnType<typeof useArchiveBrowser>;
type ArchiveIntegration = ReturnType<typeof useArchiveIntegration>;
type ServerConnect = ReturnType<typeof useServerConnect>;
type Selection = ReturnType<typeof useSelection>;
type Sidebar = ReturnType<typeof useSidebar>;

/**
 * Keep `location.hash` in sync with browsing state and apply deep links.
 */
export function useLocationHashRouting(opts: {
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

  /** Avoid echo loops when we apply a hash ourselves. */
  let applyingHash = false;

  function isApplyingHash() {
    return applyingHash;
  }

  function writeLocationHash() {
    if (applyingHash || typeof window === 'undefined') return;
    // Boot connects to a server before opening `#/tags/…` — don't rewrite the
    // URL to `#/host/` in between (visible flash in the address bar).
    if (sessionRestoring.value) return;

    if (overlay.value === 'settings') {
      const next = formatSettingsLocationHash(settingsCategory.value);
      if (window.location.hash === next) return;
      applyingHash = true;
      history.replaceState(null, '', next);
      applyingHash = false;
      return;
    }

    if (!dav.session.value) {
      // Drop settings hash when closing overlay without a session.
      if (/^#\/settings(\/|$)/.test(window.location.hash)) {
        applyingHash = true;
        history.replaceState(null, '', '#/');
        applyingHash = false;
      }
      return;
    }

    if (tagBrowse.active.value && tagBrowse.activeColor.value) {
      const next = formatTagLocationHash(tagBrowse.activeColor.value);
      if (window.location.hash === next) return;
      applyingHash = true;
      history.replaceState(null, '', next);
      applyingHash = false;
      return;
    }

    const host =
      (servers.active.value ? hostLabel(servers.active.value.url) : null) ||
      hostLabel(dav.session.value.baseUrl);
    if (!host) return;
    const path = archive.open.value ? archive.displayPath.value : dav.path.value;
    // Archive virtual paths stay off the shareable hash for now.
    if (archive.open.value) return;
    const next = formatLocationHash(host, path);
    if (window.location.hash === next) return;
    applyingHash = true;
    history.replaceState(null, '', next);
    applyingHash = false;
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
      writeLocationHash();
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
    const target = parseLocationHash(hash, servers.servers.value);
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
      writeLocationHash();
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

  return {
    writeLocationHash,
    applyLocationHash,
    isApplyingHash,
    enterSettings,
    openSettings,
    closeOverlay,
    setSettingsCategory,
  };
}
