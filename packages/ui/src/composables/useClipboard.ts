import { computed, shallowRef } from 'vue';
import type { DavResource } from '@webdav-client/core';

export type ClipboardMode = 'cut' | 'copy';

export interface ClipboardEntry {
  path: string;
  name: string;
  isDir: boolean;
  /** Server the item was staged from — enables cross-server paste. */
  serverId: string;
  mime?: string | null;
}

export interface ClipboardState {
  mode: ClipboardMode;
  entries: ClipboardEntry[];
}

export function useClipboard() {
  const state = shallowRef<ClipboardState | null>(null);
  const hasClipboard = computed(() => (state.value?.entries.length ?? 0) > 0);

  function stage(mode: ClipboardMode, items: DavResource[], serverId: string) {
    if (!items.length || !serverId) {
      state.value = null;
      return;
    }
    state.value = {
      mode,
      entries: items.map((i) => ({
        path: i.isDir && !i.path.endsWith('/') ? `${i.path}/` : i.path,
        name: i.name,
        isDir: i.isDir,
        serverId,
        mime: i.mime,
      })),
    };
  }

  function clear() {
    state.value = null;
  }

  return { state, hasClipboard, stage, clear };
}
