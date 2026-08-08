import { computed, type ComputedRef, type Ref } from 'vue';
import type { DavResource } from '@webdav-client/core';
import type { Platform } from '@webdav-client/platform-api';
import { t } from '../../i18n/index.js';
import { formatListingStats, formatSelectionStats } from '../../format/listingStats.js';
import { folderNameFromPath } from '../locationHash.js';
import { hostLabel } from '../useServersRegistry.js';
import { readHostUserName, resolveAccountUserName } from '../hostUser.js';
import { performHostLogout } from '../../browser/hostLogout.js';
import {
  settingsCategoryLabel,
  type SettingsCategory,
} from '../../browser/settingsCategories.js';
import type { useArchiveBrowser } from '../useArchiveBrowser.js';
import type { useDavSession } from '../useDavSession.js';
import type { useSearch } from '../useSearch.js';
import type { useSelection } from '../useSelection.js';
import type { useServersRegistry } from '../useServersRegistry.js';
import type { useTagBrowse } from '../useTagBrowse.js';

export interface BrowserHeaderDeps {
  title: string;
  platform: Platform;
  overlay: Ref<'none' | 'settings'>;
  settingsCategory: Ref<SettingsCategory>;
  selectionChrome: ComputedRef<boolean>;
  dualPane: ComputedRef<boolean>;
  focusedPane: Ref<'a' | 'b'>;
  searchPane: Ref<'a' | 'b'>;
  selection: ReturnType<typeof useSelection>;
  secondarySelection: ReturnType<typeof useSelection>;
  listingItems: ComputedRef<DavResource[]>;
  secondaryListingItems: ComputedRef<DavResource[]>;
  tagBrowseShowingA: ComputedRef<boolean>;
  tagBrowseMirrored: ComputedRef<boolean>;
  tagBrowse: ReturnType<typeof useTagBrowse>;
  archive: ReturnType<typeof useArchiveBrowser>;
  search: ReturnType<typeof useSearch>;
  dav: ReturnType<typeof useDavSession>;
  servers: ReturnType<typeof useServersRegistry>;
  sessionRestoring?: Ref<boolean>;
  secondary: {
    folderSelf: {
      value: { quotaAvailable?: number | null; quotaUsed?: number | null } | null;
    };
  };
}

/** Topbar title, subtitle, per-pane status, and account chrome. */
export function useBrowserHeader(deps: BrowserHeaderDeps) {
  const {
    title,
    platform,
    overlay,
    settingsCategory,
    selectionChrome,
    dualPane,
    focusedPane,
    searchPane,
    selection,
    secondarySelection,
    listingItems,
    secondaryListingItems,
    tagBrowseShowingA,
    tagBrowseMirrored,
    tagBrowse,
    archive,
    search,
    dav,
    servers,
    sessionRestoring,
    secondary,
  } = deps;

  /** Pred topbar title: Settings, selection, folder name, or server name at root. */
  const headerTitle = computed(() => {
    // Keep chrome stable under the boot splash (no PRO→FS / connect flashes).
    if (sessionRestoring?.value) return title;
    if (overlay.value === 'settings') return t('Settings');
    if (selectionChrome.value) {
      const n =
        dualPane.value && focusedPane.value === 'b'
          ? secondarySelection.count.value
          : selection.count.value;
      return t('Selected: %d', n);
    }
    // Dual: keep chrome stable — folder / tags / stats live in each pane.
    if (dualPane.value && dav.session.value) return title;
    // Single-pane search: show scope in the title (dual keeps brand title).
    if (search.active.value && dav.session.value) {
      if (search.scope.value === 'all') return t('Search: All folders');
      const folder =
        folderNameFromPath(dav.path.value) ||
        servers.active.value?.label ||
        hostLabel(dav.session.value.baseUrl) ||
        title;
      return t('Search: %s', folder);
    }
    if (tagBrowseShowingA.value) return tagBrowse.title.value;
    if (!dav.session.value) return title;
    if (archive.open.value) {
      return (
        folderNameFromPath(archive.displayPath.value) ||
        servers.active.value?.label ||
        title
      );
    }
    const folder = folderNameFromPath(dav.path.value);
    if (folder) return folder;
    return servers.active.value?.label || hostLabel(dav.session.value.baseUrl) || title;
  });

  /** When true, topbar subtitle is the TiarApps / author link instead of listing stats. */
  const headerBrandSubtitle = computed(
    () =>
      dualPane.value &&
      !!dav.session.value &&
      overlay.value !== 'settings' &&
      !selectionChrome.value,
  );

  /** Pred topbar subtitle: settings category, listing stats, or selection breakdown. */
  const headerSubtitle = computed(() => {
    if (sessionRestoring?.value) return '';
    if (overlay.value === 'settings') {
      return t(settingsCategoryLabel(settingsCategory.value));
    }
    if (selectionChrome.value) {
      if (dualPane.value && focusedPane.value === 'b') {
        return formatSelectionStats(
          secondarySelection.selectedItems(secondaryListingItems.value),
        );
      }
      return formatSelectionStats(selection.selectedItems(listingItems.value));
    }
    if (headerBrandSubtitle.value) return '';
    if (tagBrowseShowingA.value) {
      if (tagBrowse.loading.value) return t('Loading…');
      return formatListingStats(listingItems.value);
    }
    if (archive.open.value) {
      return formatListingStats(listingItems.value);
    }
    if (search.active.value && search.status.value) return search.status.value;
    if (!dav.session.value) return t('Connect a WebDAV server');
    return formatListingStats(
      listingItems.value,
      dav.folderSelf.value?.quotaAvailable ?? null,
      dav.folderSelf.value?.quotaUsed ?? null,
    );
  });

  const primaryPaneStatus = computed(() => {
    if (tagBrowseShowingA.value) {
      return tagBrowse.loading.value ? t('Loading…') : formatListingStats(listingItems.value);
    }
    if (search.active.value && searchPane.value === 'a' && search.status.value) {
      return search.status.value;
    }
    if (archive.open.value) return formatListingStats(listingItems.value);
    return formatListingStats(
      listingItems.value,
      dav.folderSelf.value?.quotaAvailable ?? null,
      dav.folderSelf.value?.quotaUsed ?? null,
    );
  });

  const secondaryPaneStatus = computed(() => {
    if (tagBrowseMirrored.value) {
      return tagBrowse.loading.value
        ? t('Loading…')
        : formatListingStats(secondaryListingItems.value);
    }
    if (search.active.value && searchPane.value === 'b' && search.status.value) {
      return search.status.value;
    }
    return formatListingStats(
      secondaryListingItems.value,
      secondary.folderSelf.value?.quotaAvailable ?? null,
      secondary.folderSelf.value?.quotaUsed ?? null,
    );
  });

  const hostHint = computed(() => {
    if (archive.open.value) return archive.displayPath.value;
    if (search.active.value && search.status.value) return search.status.value;
    if (!dav.session.value) return t('Connect a WebDAV server');
    try {
      return new URL(dav.session.value.baseUrl).host;
    } catch {
      return dav.session.value.baseUrl;
    }
  });

  const accountDisplayName = computed(() => {
    const user = resolveAccountUserName({
      sessionUser: dav.session.value?.username,
      hostUser: readHostUserName(),
      configUser: platform.config.davUser,
      storedUser: servers.active.value?.user,
    });
    return user || t('Guest');
  });

  const accountHostLine = computed(() => {
    if (servers.active.value?.label) return servers.active.value.label;
    const base = dav.session.value?.baseUrl || platform.config.davBaseUrl || '';
    return base ? hostLabel(base) : '';
  });

  const canLogout = computed(() => !!platform.config.canLogout);

  async function onAccountLogout() {
    if (!canLogout.value) return;
    const id = servers.activeId.value;
    if (id) await servers.clearPassword(id);
    dav.disconnect();
    performHostLogout();
  }

  return {
    headerTitle,
    headerBrandSubtitle,
    headerSubtitle,
    primaryPaneStatus,
    secondaryPaneStatus,
    hostHint,
    accountDisplayName,
    accountHostLine,
    canLogout,
    onAccountLogout,
  };
}

export type BrowserHeader = ReturnType<typeof useBrowserHeader>;
