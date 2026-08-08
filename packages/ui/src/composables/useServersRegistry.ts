import { computed, ref, shallowRef } from 'vue';
import type { SecureStore } from '@webdav-client/platform-api';
import { createId } from '../id.js';
import {
  isServerColor,
  nextFreeServerColor,
  type ServerColor,
} from './serverColors.js';
import {
  isFolderArchiveAdapter,
  isServerKind,
  type FolderArchiveAdapter,
  type ServerKind,
} from '../dav/folderArchive.js';

const LS_SERVERS = 'wd_servers';
const LS_ACTIVE = 'wd_active_server_id';

export const BUILTIN_SERVER_ID = 'builtin';

export interface ServerRecord {
  id: string;
  url: string;
  user: string;
  label: string;
  color: ServerColor;
  /** Host / config server — cannot be removed from the registry. */
  locked?: boolean;
  /**
   * Product class preference. `auto` (default) fingerprints on connect.
   * `generic` disables server-side folder ZIP.
   */
  kind?: ServerKind;
  /**
   * Last known folder→ZIP adapter (`null` = unsupported / unknown).
   * Updated after connect probe when `kind` is `auto`.
   */
  folderArchive?: FolderArchiveAdapter | null;
}

function pwKey(id: string): string {
  return `wd_server_pw_${id}`;
}

function hostLabel(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url || 'Server';
  }
}

function assignMissingColors(
  rows: Array<Omit<ServerRecord, 'color'> & { color?: ServerColor }>,
): ServerRecord[] {
  const taken = new Set<ServerColor>();
  for (const s of rows) {
    if (s.color && isServerColor(s.color)) taken.add(s.color);
  }
  return rows.map((s) => {
    if (s.color && isServerColor(s.color)) {
      return { ...s, color: s.color };
    }
    const color = nextFreeServerColor(taken);
    taken.add(color);
    return {
      id: s.id,
      url: s.url,
      user: s.user,
      label: s.label,
      color,
      locked: s.locked,
      kind: s.kind,
      folderArchive: s.folderArchive,
    };
  });
}

function readMeta(): ServerRecord[] {
  try {
    const raw = localStorage.getItem(LS_SERVERS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Array<
      Partial<ServerRecord> & { password?: string }
    >;
    if (!Array.isArray(parsed)) return [];
    const rows = parsed
      .filter((s) => s && typeof s.url === 'string')
      .map((s) => {
        const kind = isServerKind(s.kind) ? s.kind : undefined;
        let folderArchive: FolderArchiveAdapter | null | undefined;
        if (s.folderArchive === null) folderArchive = null;
        else if (isFolderArchiveAdapter(s.folderArchive)) {
          folderArchive = s.folderArchive;
        }
        return {
          id: String(s.id || createId()),
          url: String(s.url),
          user: String(s.user || ''),
          label: String(s.label || hostLabel(String(s.url))),
          color: isServerColor(s.color) ? s.color : undefined,
          locked: !!s.locked,
          kind,
          folderArchive,
        };
      });
    return assignMissingColors(rows);
  } catch {
    return [];
  }
}

function writeMeta(list: ServerRecord[]) {
  localStorage.setItem(LS_SERVERS, JSON.stringify(list));
}

export { hostLabel };

function newId(): string {
  return createId();
}

/**
 * Saved servers (meta in localStorage; passwords via SecureStore for desktop keychain later).
 */
export function useServersRegistry(secrets: SecureStore) {
  const initial = readMeta();
  const servers = shallowRef<ServerRecord[]>(initial);
  // Persist migrated colors once.
  if (initial.length) writeMeta(initial);

  const activeId = ref<string | null>(localStorage.getItem(LS_ACTIVE));

  const active = computed(
    () => servers.value.find((s) => s.id === activeId.value) ?? null,
  );

  function persist() {
    writeMeta(servers.value);
  }

  function setActive(id: string | null) {
    activeId.value = id;
    if (id) localStorage.setItem(LS_ACTIVE, id);
    else localStorage.removeItem(LS_ACTIVE);
  }

  async function getPassword(id: string): Promise<string> {
    return (await secrets.get(pwKey(id))) ?? '';
  }

  function takenColors(exceptId?: string | null): ServerColor[] {
    return servers.value
      .filter((s) => s.id !== exceptId)
      .map((s) => s.color);
  }

  async function upsert(input: {
    id?: string;
    url: string;
    user: string;
    password: string;
    label?: string;
    color?: ServerColor;
    locked?: boolean;
    kind?: ServerKind;
    folderArchive?: FolderArchiveAdapter | null;
  }): Promise<ServerRecord> {
    const url = input.url.trim();
    const list = [...servers.value];
    let rec = input.id ? list.find((s) => s.id === input.id) : undefined;
    if (!rec) {
      rec = list.find((s) => s.url.replace(/\/+$/, '') === url.replace(/\/+$/, ''));
    }
    if (!rec) {
      const color =
        input.color &&
        isServerColor(input.color) &&
        !takenColors().includes(input.color)
          ? input.color
          : nextFreeServerColor(takenColors());
      rec = {
        id: input.id || newId(),
        url,
        user: input.user,
        label: input.label?.trim() || hostLabel(url),
        color,
        locked: !!input.locked,
        kind: input.kind && isServerKind(input.kind) ? input.kind : 'auto',
        folderArchive:
          input.folderArchive === undefined ? undefined : input.folderArchive,
      };
      list.push(rec);
    } else {
      rec.url = url;
      rec.user = input.user;
      if (input.label?.trim()) rec.label = input.label.trim();
      if (
        input.color &&
        isServerColor(input.color) &&
        !takenColors(rec.id).includes(input.color)
      ) {
        rec.color = input.color;
      }
      if (input.locked != null) rec.locked = input.locked;
      if (input.kind != null && isServerKind(input.kind)) rec.kind = input.kind;
      if (input.folderArchive !== undefined) {
        rec.folderArchive = input.folderArchive;
      }
    }
    servers.value = list;
    persist();
    if (input.password) await secrets.set(pwKey(rec.id), input.password);
    setActive(rec.id);
    return rec;
  }

  /** Patch meta fields without reconnecting (e.g. after folder-ZIP probe). */
  function patch(
    id: string,
    fields: Partial<
      Pick<ServerRecord, 'kind' | 'folderArchive' | 'label' | 'color'>
    >,
  ) {
    const list = [...servers.value];
    const rec = list.find((s) => s.id === id);
    if (!rec) return;
    if (fields.kind != null && isServerKind(fields.kind)) rec.kind = fields.kind;
    if (fields.folderArchive !== undefined) {
      rec.folderArchive = fields.folderArchive;
    }
    if (fields.label?.trim()) rec.label = fields.label.trim();
    if (fields.color && isServerColor(fields.color)) rec.color = fields.color;
    servers.value = list;
    persist();
  }

  async function remove(id: string) {
    const target = servers.value.find((s) => s.id === id);
    if (target?.locked) return;
    servers.value = servers.value.filter((s) => s.id !== id);
    persist();
    await secrets.delete(pwKey(id));
    if (activeId.value === id) setActive(null);
  }

  async function clearPassword(id: string) {
    await secrets.delete(pwKey(id));
  }

  function reorder(orderedIds: string[]) {
    const map = new Map(servers.value.map((s) => [s.id, s]));
    const next = orderedIds.map((id) => map.get(id)).filter(Boolean) as ServerRecord[];
    for (const s of servers.value) {
      if (!orderedIds.includes(s.id)) next.push(s);
    }
    servers.value = next;
    persist();
  }

  function colorOf(id: string | null | undefined): ServerColor | null {
    if (!id) return null;
    return servers.value.find((s) => s.id === id)?.color ?? null;
  }

  return {
    servers,
    activeId,
    active,
    setActive,
    getPassword,
    clearPassword,
    upsert,
    patch,
    remove,
    reorder,
    takenColors,
    colorOf,
  };
}
