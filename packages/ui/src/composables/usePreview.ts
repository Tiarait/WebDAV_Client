import { ref } from 'vue';
import type { DavResource } from '@webdav-client/core';

/**
 * Tracks which item is currently shown in the preview sheet.
 * `serverId` is the owning DAV server (dual-pane / tag browse) so GET/Open
 * use the correct client — not always the left/active session.
 */
export function usePreview() {
  const open = ref(false);
  const item = ref<DavResource | null>(null);
  const serverId = ref<string | null>(null);

  function show(target: DavResource, ownerServerId?: string | null): boolean {
    if (target.isDir) return false;
    item.value = target;
    serverId.value = ownerServerId ?? null;
    open.value = true;
    return true;
  }

  function close() {
    open.value = false;
    item.value = null;
    serverId.value = null;
  }

  return { open, item, serverId, show, close };
}
