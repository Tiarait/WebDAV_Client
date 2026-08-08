import { computed, ref } from 'vue';
import type { FolderArchiveAdapter } from './folderArchive.js';

/** Per-server folder-ZIP adapter (session cache; also mirrored on ServerRecord). */
const byServerId = ref<Map<string, FolderArchiveAdapter | null>>(new Map());

export function setFolderArchiveAdapter(
  serverId: string | null | undefined,
  adapter: FolderArchiveAdapter | null,
) {
  if (!serverId) return;
  const next = new Map(byServerId.value);
  next.set(serverId, adapter);
  byServerId.value = next;
}

export function getFolderArchiveAdapter(
  serverId: string | null | undefined,
): FolderArchiveAdapter | null {
  if (!serverId) return null;
  return byServerId.value.get(serverId) ?? null;
}

export function clearFolderArchiveAdapters() {
  byServerId.value = new Map();
}

export function canFolderArchive(serverId: string | null | undefined): boolean {
  return getFolderArchiveAdapter(serverId) != null;
}

/** Reactive: true when the given server id currently supports folder ZIP. */
export function useFolderArchiveCapability(
  serverId: () => string | null | undefined,
) {
  return computed(() => canFolderArchive(serverId()));
}
