import type { SecureStore } from '@webdav-client/platform-api';
import type { AppPrefs, FileOpenAction } from './useAppPrefs.js';
import { normalizeLimitPrefs } from './useAppPrefs.js';
import { normalizeDateTimeFormatPrefs } from '../format/dateTimePrefs.js';
import { createId } from '../id.js';
import type { SortDir, SortOrder } from './useListingSort.js';
import {
  BUILTIN_SERVER_ID,
  type ServerRecord,
} from './useServersRegistry.js';
import { isServerColor, nextFreeServerColor, type ServerColor } from './serverColors.js';
import {
  isFolderArchiveAdapter,
  isServerKind,
} from '../dav/folderArchive.js';
import type { ViewMode, ViewSize } from '../browser/viewMode.js';
import { COLOR_KEYS, LS_OPACITY, saveCustomColors } from '../palette/dom.js';
import type {
  ColorScheme,
  OpacityKey,
  ThemePalette,
} from '../palette/types.js';
import { isLocale } from '../i18n/locales.js';

export const BACKUP_KIND = 'webdav-client-settings';
export const BACKUP_VERSION = 1;

export interface SettingsBackupServer {
  id: string;
  url: string;
  user: string;
  label: string;
  color?: string;
  password?: string;
  lastPath?: string;
  kind?: string;
  folderArchive?: string | null;
}

export interface SettingsBackup {
  kind: typeof BACKUP_KIND;
  version: number;
  exportedAt: string;
  includesPasswords: boolean;
  locale?: string;
  theme?: 'light' | 'dark';
  prefs?: AppPrefs;
  palette?: {
    scheme: ColorScheme;
    opacity: Record<OpacityKey, number>;
  };
  view?: { mode: ViewMode; size: ViewSize };
  sort?: { order: SortOrder; dir: SortDir };
  servers?: SettingsBackupServer[];
  activeServerId?: string | null;
  pins?: unknown;
  tags?: unknown;
}

export function serverPathStorageKey(serverId: string): string {
  return `wd_server_path_${serverId}`;
}

function pwStorageKey(id: string): string {
  return `wd_server_pw_${id}`;
}

/** Locked embed / host builtin — never leave the device via settings backup. */
export function isEmbedServer(s: { id: string; locked?: boolean }): boolean {
  return s.id === BUILTIN_SERVER_ID || !!s.locked;
}

export function embedServerIds(servers: Array<{ id: string; locked?: boolean }>): Set<string> {
  const ids = new Set<string>([BUILTIN_SERVER_ID]);
  for (const s of servers) {
    if (isEmbedServer(s)) ids.add(s.id);
  }
  return ids;
}

/** Drop per-server maps (pins/tags) for embed ids. */
export function omitEmbedServerMaps(
  data: unknown,
  embedIds: Iterable<string>,
): unknown {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  const omit = new Set(embedIds);
  omit.add(BUILTIN_SERVER_ID);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
    if (omit.has(k)) continue;
    out[k] = v;
  }
  return out;
}

/** Import maps without touching embed keys; keep current embed pins/tags. */
export function mergeKeepingEmbedMaps(
  imported: unknown,
  current: unknown,
  embedIds: Iterable<string>,
): unknown {
  const stripped = omitEmbedServerMaps(imported, embedIds);
  const preserve = new Set(embedIds);
  preserve.add(BUILTIN_SERVER_ID);
  const kept: Record<string, unknown> = {};
  if (current && typeof current === 'object' && !Array.isArray(current)) {
    for (const [k, v] of Object.entries(current as Record<string, unknown>)) {
      if (preserve.has(k)) kept[k] = v;
    }
  }
  if (!stripped || typeof stripped !== 'object' || Array.isArray(stripped)) {
    return Object.keys(kept).length ? kept : stripped;
  }
  return { ...(stripped as Record<string, unknown>), ...kept };
}

function isFileOpenAction(v: unknown): v is FileOpenAction {
  return v === 'preview' || v === 'download' || v === 'browser' || v === 'menu';
}

function isThemePalette(v: unknown): v is ThemePalette {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return COLOR_KEYS.every((k) => typeof o[k] === 'string');
}

function isColorScheme(v: unknown): v is ColorScheme {
  if (!v || typeof v !== 'object') return false;
  const o = v as { light?: unknown; dark?: unknown };
  return isThemePalette(o.light) && isThemePalette(o.dark);
}

/** Build a typed backup object from current app state. */
export function buildSettingsBackup(input: {
  includePasswords: boolean;
  locale: string;
  theme: 'light' | 'dark';
  prefs: AppPrefs;
  scheme: ColorScheme;
  opacity: Record<OpacityKey, number>;
  viewMode: ViewMode;
  viewSize: ViewSize;
  sortOrder: SortOrder;
  sortDir: SortDir;
  servers: SettingsBackupServer[];
  activeServerId: string | null;
  pins?: unknown;
  tags?: unknown;
}): SettingsBackup {
  return {
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    includesPasswords: input.includePasswords,
    locale: input.locale,
    theme: input.theme,
    prefs: { ...input.prefs },
    palette: {
      scheme: {
        light: { ...input.scheme.light },
        dark: { ...input.scheme.dark },
      },
      opacity: { ...input.opacity },
    },
    view: { mode: input.viewMode, size: input.viewSize },
    sort: { order: input.sortOrder, dir: input.sortDir },
    servers: input.servers.map((s) => {
      const out: SettingsBackupServer = {
        id: s.id,
        url: s.url,
        user: s.user,
        label: s.label,
      };
      if (s.color) out.color = s.color;
      if (s.lastPath) out.lastPath = s.lastPath;
      if (s.kind) out.kind = s.kind;
      if (s.folderArchive !== undefined) out.folderArchive = s.folderArchive;
      if (input.includePasswords && s.password) out.password = s.password;
      return out;
    }),
    activeServerId: input.activeServerId,
    pins: input.pins,
    tags: input.tags,
  };
}

export function parseSettingsBackup(raw: unknown): SettingsBackup {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid backup file');
  }
  const o = raw as Record<string, unknown>;
  if (o.kind !== BACKUP_KIND) {
    throw new Error('Not a WebDAV Client settings backup');
  }
  const version = Number(o.version);
  if (!Number.isFinite(version) || version < 1 || version > BACKUP_VERSION) {
    throw new Error('Unsupported backup version');
  }

  const backup: SettingsBackup = {
    kind: BACKUP_KIND,
    version,
    exportedAt: typeof o.exportedAt === 'string' ? o.exportedAt : '',
    includesPasswords: !!o.includesPasswords,
  };

  if (typeof o.locale === 'string' && isLocale(o.locale)) backup.locale = o.locale;
  if (o.theme === 'light' || o.theme === 'dark') backup.theme = o.theme;

  if (o.prefs && typeof o.prefs === 'object') {
    const p = o.prefs as Partial<AppPrefs>;
    const dt = normalizeDateTimeFormatPrefs(p);
    backup.prefs = {
      fileOpenAction: isFileOpenAction(p.fileOpenAction)
        ? p.fileOpenAction
        : 'preview',
      doubleClickToOpen: !!p.doubleClickToOpen,
      renameOnNameClick: !!p.renameOnNameClick,
      mediumSizePreviews: !!p.mediumSizePreviews,
      showListingBack:
        p.showListingBack === undefined ? true : !!p.showListingBack,
      dualPane: !!p.dualPane,
      serverHealthCheck:
        p.serverHealthCheck === undefined ? false : !!p.serverHealthCheck,
      dateFormat: dt.dateFormat,
      timeFormat: dt.timeFormat,
      relativeDates: dt.relativeDates,
      limits: normalizeLimitPrefs(p.limits),
    };
  }

  if (o.palette && typeof o.palette === 'object') {
    const pal = o.palette as { scheme?: unknown; opacity?: unknown };
    if (isColorScheme(pal.scheme)) {
      const opacityIn =
        pal.opacity && typeof pal.opacity === 'object'
          ? (pal.opacity as Record<string, unknown>)
          : {};
      const opacityDefaults: Record<OpacityKey, number> = {
        topbar: 100,
        toolbar: 100,
        sidebar: 100,
        card: 38,
        border: 15,
      };
      const opacity = {} as Record<OpacityKey, number>;
      (Object.keys(LS_OPACITY) as OpacityKey[]).forEach((k) => {
        const n = Number(opacityIn[k]);
        opacity[k] = Number.isFinite(n)
          ? Math.min(100, Math.max(0, n))
          : opacityDefaults[k];
      });
      backup.palette = { scheme: pal.scheme, opacity };
    }
  }

  if (o.view && typeof o.view === 'object') {
    const v = o.view as { mode?: unknown; size?: unknown };
    if (v.mode === 'list' || v.mode === 'grid') {
      backup.view = {
        mode: v.mode,
        size: v.size === 'S' || v.size === 'L' || v.size === 'XL' ? v.size : 'L',
      };
    }
  }

  if (o.sort && typeof o.sort === 'object') {
    const s = o.sort as { order?: unknown; dir?: unknown };
    if (s.order === 'name' || s.order === 'date' || s.order === 'size') {
      backup.sort = {
        order: s.order,
        dir: s.dir === 'desc' ? 'desc' : 'asc',
      };
    }
  }

  if (Array.isArray(o.servers)) {
    backup.servers = o.servers
      .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
      .filter((s) => typeof s.url === 'string' && s.url.trim())
      .filter((s) => {
        const id = typeof s.id === 'string' ? s.id : '';
        return id !== BUILTIN_SERVER_ID && !s.locked;
      })
      .map((s) => {
        const id =
          typeof s.id === 'string' && s.id ? s.id : createId();
        const url = String(s.url).trim();
        const rec: SettingsBackupServer = {
          id,
          url,
          user: typeof s.user === 'string' ? s.user : '',
          label:
            typeof s.label === 'string' && s.label.trim()
              ? s.label.trim()
              : url,
        };
        if (typeof s.password === 'string' && s.password) {
          rec.password = s.password;
        }
        if (typeof s.lastPath === 'string' && s.lastPath) {
          rec.lastPath = s.lastPath;
        }
        if (typeof s.color === 'string' && s.color) {
          rec.color = s.color;
        }
        if (isServerKind(s.kind)) rec.kind = s.kind;
        if (s.folderArchive === null) rec.folderArchive = null;
        else if (isFolderArchiveAdapter(s.folderArchive)) {
          rec.folderArchive = s.folderArchive;
        }
        return rec;
      });
  }

  if (o.activeServerId === null || typeof o.activeServerId === 'string') {
    const id = o.activeServerId as string | null;
    backup.activeServerId = id === BUILTIN_SERVER_ID ? null : id;
  }

  if ('pins' in o) backup.pins = omitEmbedServerMaps(o.pins, [BUILTIN_SERVER_ID]);
  if ('tags' in o) backup.tags = omitEmbedServerMaps(o.tags, [BUILTIN_SERVER_ID]);

  return backup;
}

export async function readBackupFile(file: File): Promise<SettingsBackup> {
  const text = await file.text();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Invalid JSON');
  }
  return parseSettingsBackup(raw);
}

export function downloadSettingsBackup(backup: SettingsBackup, filename?: string) {
  const blob = new Blob([JSON.stringify(backup, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = filename ?? `webdav-client-settings-${stamp}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Persist backup into localStorage (+ SecureStore for passwords), then caller should reload.
 */
export async function applySettingsBackup(
  backup: SettingsBackup,
  secrets: SecureStore,
  currentServers: ServerRecord[],
): Promise<void> {
  if (backup.locale) {
    localStorage.setItem('wd_lang', backup.locale);
  }
  if (backup.theme) {
    localStorage.setItem('theme', backup.theme);
  }
  if (backup.prefs) {
    localStorage.setItem('wd_prefs', JSON.stringify(backup.prefs));
  }
  if (backup.palette) {
    saveCustomColors(backup.palette.scheme);
    (Object.keys(LS_OPACITY) as OpacityKey[]).forEach((k) => {
      localStorage.setItem(LS_OPACITY[k], String(backup.palette!.opacity[k]));
    });
  }
  if (backup.view) {
    localStorage.setItem('view_mode', backup.view.mode);
    localStorage.setItem('view_size', backup.view.size);
  }
  if (backup.sort) {
    localStorage.setItem('sort_order', backup.sort.order);
    localStorage.setItem('sort_dir', backup.sort.dir);
  }

  if (backup.servers) {
    const preserved = currentServers.filter(isEmbedServer);
    const embedIds = embedServerIds(currentServers);

    for (const s of currentServers) {
      if (embedIds.has(s.id)) continue;
      await secrets.delete(pwStorageKey(s.id));
      try {
        localStorage.removeItem(serverPathStorageKey(s.id));
      } catch {
        /* ignore */
      }
    }

    const imported = backup.servers.filter((s) => !embedIds.has(s.id));

    const taken = new Set<ServerColor>();
    const meta: ServerRecord[] = [];

    for (const s of preserved) {
      taken.add(s.color);
      meta.push({
        id: s.id,
        url: s.url,
        user: s.user,
        label: s.label,
        color: s.color,
        locked: true,
      });
    }

    for (const s of imported) {
      let color = isServerColor(s.color) ? s.color : null;
      if (color && taken.has(color)) color = null;
      if (!color) color = nextFreeServerColor(taken);
      taken.add(color);
      meta.push({
        id: s.id,
        url: s.url,
        user: s.user,
        label: s.label,
        color,
        kind: isServerKind(s.kind) ? s.kind : undefined,
        folderArchive:
          s.folderArchive === null
            ? null
            : isFolderArchiveAdapter(s.folderArchive)
              ? s.folderArchive
              : undefined,
      });
    }
    localStorage.setItem('wd_servers', JSON.stringify(meta));

    for (const s of imported) {
      if (s.password) await secrets.set(pwStorageKey(s.id), s.password);
      if (s.lastPath) {
        localStorage.setItem(serverPathStorageKey(s.id), s.lastPath);
      }
    }

    const preferred = backup.activeServerId;
    const active =
      preferred &&
      !embedIds.has(preferred) &&
      meta.some((s) => s.id === preferred)
        ? preferred
        : (meta.find((s) => !isEmbedServer(s))?.id ??
          meta.find((s) => isEmbedServer(s))?.id ??
          null);
    if (active) localStorage.setItem('wd_active_server_id', active);
    else localStorage.removeItem('wd_active_server_id');
  }

  // pins / tags applied by caller (usePins / useItemTags) before reload
}
