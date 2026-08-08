import type { Ref } from 'vue';
import type { Platform } from '@webdav-client/platform-api';
import type { useAppPrefs } from '../useAppPrefs.js';
import type { useDialogs } from '../useDialogs.js';
import type { useItemTags } from '../useItemTags.js';
import type { useListingSort } from '../useListingSort.js';
import type { usePalette, ColorKey, OpacityKey } from '../usePalette.js';
import type { usePins } from '../usePins.js';
import type { useServersRegistry } from '../useServersRegistry.js';
import type { useTheme } from '../useTheme.js';
import type { ThemeMode } from '../useTheme.js';
import type { useToast } from '../useToast.js';
import {
  applySettingsBackup,
  buildSettingsBackup,
  downloadSettingsBackup,
  embedServerIds,
  isEmbedServer,
  mergeKeepingEmbedMaps,
  omitEmbedServerMaps,
  readBackupFile,
  serverPathStorageKey,
} from '../settingsBackup.js';
import { setLocale, t, type Locale } from '../../i18n/index.js';

type Servers = ReturnType<typeof useServersRegistry>;
type Palette = ReturnType<typeof usePalette>;
type AppPrefsApi = ReturnType<typeof useAppPrefs>;
type ListingSort = ReturnType<typeof useListingSort>;
type Pins = ReturnType<typeof usePins>;
type ItemTags = ReturnType<typeof useItemTags>;
type ThemeApi = ReturnType<typeof useTheme>;
type Dialogs = ReturnType<typeof useDialogs>;
type Toast = ReturnType<typeof useToast>;

/**
 * Settings export/import/reset + palette color/opacity helpers.
 */
export function useSettingsIO(opts: {
  platform: Platform;
  servers: Servers;
  pins: Pins;
  itemTags: ItemTags;
  palette: Palette;
  appPrefs: AppPrefsApi;
  listingSort: ListingSort;
  theme: Ref<ThemeMode>;
  setTheme: ThemeApi['setTheme'];
  appLocale: Ref<Locale>;
  dialogs: Dialogs;
  toast: Toast;
  closeOverlay?: () => void;
}) {
  const {
    platform,
    servers,
    pins,
    itemTags,
    palette,
    appPrefs,
    listingSort,
    theme,
    setTheme,
    appLocale,
    dialogs,
    toast,
    closeOverlay,
  } = opts;

  async function requestLocale(lang: Locale) {
    if (lang === 'ru') {
      closeOverlay?.();
      const message = [
        'Украина находится в состоянии войны с РФ.',
        'Только для удобства пользователей доступен русский язык.',
        'Основной язык приложения — 🇺🇦 украинский.',
        '',
        'В 2022 году РФ начала полномасштабное вторжение на территорию Украины и продолжает убивать мирное население и разрушать города до сих пор. Это факт.',
      ].join('\n');
      const ok = await dialogs.confirm(message, {
        title: 'Внимание',
        okLabel: 'Продолжить',
        cancelLabel: 'Остаться',
        icon: 'warning',
      });
      if (!ok) return;
    }
    setLocale(lang);
  }

  async function requestResetColors() {
    const ok = await dialogs.confirm(t('Reset theme to default?'), {
      title: t('Confirm'),
      okLabel: t('Confirm'),
      icon: 'warning',
    });
    if (!ok) return;
    palette.resetColors();
    toast.show(t('Theme reset'));
  }

  async function requestResetAllSettings() {
    const ok = await dialogs.confirm(
      t(
        'Reset appearance, behavior, view, and sort to defaults? Servers, pins, and tags are kept.',
      ),
      {
        title: t('Reset all settings'),
        okLabel: t('Reset'),
        danger: true,
        icon: 'warning',
      },
    );
    if (!ok) return;
    palette.resetColors();
    appPrefs.reset();
    listingSort.reset();
    try {
      localStorage.removeItem('theme');
    } catch {
      /* ignore */
    }
    setTheme(
      typeof window !== 'undefined' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light',
    );
    toast.show(t('Settings reset'));
  }

  async function exportSettings(includePasswords: boolean) {
    const embedIds = embedServerIds(servers.servers.value);
    const exportable = servers.servers.value.filter((s) => !isEmbedServer(s));
    const serverRows = await Promise.all(
      exportable.map(async (s) => {
        const lastPath =
          localStorage.getItem(serverPathStorageKey(s.id)) || undefined;
        const password = includePasswords
          ? await servers.getPassword(s.id)
          : undefined;
        return {
          id: s.id,
          url: s.url,
          user: s.user,
          label: s.label,
          color: s.color,
          lastPath,
          password: password || undefined,
          kind: s.kind,
          folderArchive: s.folderArchive,
        };
      }),
    );

    let viewMode: 'list' | 'grid' = 'grid';
    let viewSize: 'S' | 'L' | 'XL' = 'L';
    try {
      const m = localStorage.getItem('view_mode');
      if (m === 'list' || m === 'grid') viewMode = m;
      const sz = localStorage.getItem('view_size');
      if (sz === 'S' || sz === 'L' || sz === 'XL') viewSize = sz;
    } catch {
      /* ignore */
    }

    const active = servers.activeId.value;
    const backup = buildSettingsBackup({
      includePasswords,
      locale: appLocale.value,
      theme: theme.value,
      prefs: { ...appPrefs.prefs.value },
      scheme: palette.scheme.value,
      opacity: { ...palette.opacity.value },
      viewMode,
      viewSize,
      sortOrder: listingSort.order.value,
      sortDir: listingSort.dir.value,
      servers: serverRows,
      activeServerId:
        active && !embedIds.has(active) && exportable.some((s) => s.id === active)
          ? active
          : (exportable[0]?.id ?? null),
      pins: omitEmbedServerMaps(pins.exportAll(), embedIds),
      tags: omitEmbedServerMaps(itemTags.exportAll(), embedIds),
    });
    downloadSettingsBackup(backup);
    toast.show(
      includePasswords
        ? t('Settings exported (includes passwords)')
        : t('Settings exported'),
    );
  }

  async function importSettings(file: File) {
    let backup;
    try {
      backup = await readBackupFile(file);
    } catch (e) {
      toast.show(
        e instanceof Error ? e.message : t('Invalid backup file'),
        'error',
      );
      return;
    }

    const hasPw = backup.servers?.some((s) => !!s.password);
    const ok = await dialogs.confirm(
      hasPw
        ? t(
            'Replace all current settings with this backup? It includes passwords. The app will reload.',
          )
        : t(
            'Replace all current settings with this backup? The app will reload.',
          ),
      {
        title: t('Import settings'),
        okLabel: t('Import'),
        cancelLabel: t('Cancel'),
        icon: 'warning',
        danger: true,
      },
    );
    if (!ok) return;

    try {
      const embedIds = embedServerIds(servers.servers.value);
      const currentPins = pins.exportAll();
      const currentTags = itemTags.exportAll();
      await applySettingsBackup(backup, platform.secrets, servers.servers.value);
      if (backup.pins != null) {
        pins.importAll(mergeKeepingEmbedMaps(backup.pins, currentPins, embedIds));
      }
      if (backup.tags != null) {
        itemTags.importAll(
          mergeKeepingEmbedMaps(backup.tags, currentTags, embedIds),
        );
      }
      toast.show(t('Settings imported'));
      location.reload();
    } catch (e) {
      toast.show(
        e instanceof Error ? e.message : t('Import failed'),
        'error',
      );
    }
  }

  function onSetColor(key: ColorKey, value: string) {
    palette.setColor(key, value);
  }

  function onSetOpacity(key: OpacityKey, value: number) {
    palette.setOpacity(key, value);
  }

  return {
    requestLocale,
    requestResetColors,
    requestResetAllSettings,
    exportSettings,
    importSettings,
    onSetColor,
    onSetOpacity,
  };
}
