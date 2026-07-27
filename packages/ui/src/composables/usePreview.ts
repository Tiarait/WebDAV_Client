import { ref } from 'vue';
import type { DavResource } from '@webdav-client/core';

/**
 * Tracks which item is currently shown in the preview sheet.
 * The sheet component owns fetching/objectUrl lifecycle for the loaded blob.
 * Any non-directory file can open the sheet; unsupported kinds show a placeholder.
 */
export function usePreview() {
  const open = ref(false);
  const item = ref<DavResource | null>(null);

  function show(target: DavResource): boolean {
    if (target.isDir) return false;
    item.value = target;
    open.value = true;
    return true;
  }

  function close() {
    open.value = false;
    item.value = null;
  }

  return { open, item, show, close };
}
