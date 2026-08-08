import type { Ref } from 'vue';
import type { DavClient, DavResource } from '@webdav-client/core';
import type { TransferMode } from '../useDragTransfer.js';
import type { useClipboard } from '../useClipboard.js';
import type { useDavSession } from '../useDavSession.js';
import type { useDialogs } from '../useDialogs.js';
import type { useSelection } from '../useSelection.js';
import type { useToast } from '../useToast.js';

export interface RelocateState {
  open: boolean;
  mode: 'move' | 'copy';
  items: DavResource[];
}

/** Bottom sheet shown on drag-and-drop before running the conflict-aware transfer. */
export interface TransferPlanState {
  open: boolean;
  entries: DavResource[];
  destFolder: string;
  mode: TransferMode;
  canMove: boolean;
  canCopy: boolean;
  srcServerId: string | null;
  destServerId: string | null;
}

export const emptyTransferPlan: TransferPlanState = {
  open: false,
  entries: [],
  destFolder: '/',
  mode: 'move',
  canMove: true,
  canCopy: true,
  srcServerId: null,
  destServerId: null,
};

/** Read-only reactive source of the currently visible items (ref or computed). */
export type ItemsSource = { readonly value: DavResource[] };

export interface PasteDest {
  path: string;
  serverId: string | null;
}

export interface FileActionsDeps {
  dav: ReturnType<typeof useDavSession>;
  dialogs: ReturnType<typeof useDialogs>;
  toast: ReturnType<typeof useToast>;
  clipboard: ReturnType<typeof useClipboard>;
  selection: ReturnType<typeof useSelection>;
  listingItems: ItemsSource;
  relocate: Ref<RelocateState>;
  transferPlan: Ref<TransferPlanState>;
  /** Progress-aware download (DAV + archive). Returns false if user canceled. */
  downloadItems: (list: DavResource[]) => boolean | Promise<boolean>;
  /** Cross-server GET→PUT queue (TransferDock). */
  crossServerQueue?: ReturnType<typeof import('../useCrossServerQueue.js').useCrossServerQueue>;
  /** Server display labels for dock subtitles. */
  serverLabel?: (serverId: string | null | undefined) => string;
  /** Rewrite PUT for browser proxy when uploading File/Blob between servers. */
  adaptBrowserPut?: (
    url: string,
    headers: Record<string, string>,
  ) => { url: string; headers: Record<string, string> };
  /** Active server id for clipboard staging / cross-server paste. */
  activeServerId: () => string | null;
  /** Build a DavClient for any saved server (ephemeral if not active). */
  getClientFor: (serverId: string) => Promise<DavClient | null>;
  /** Paste dest — focused dual pane path + server. */
  getPasteDest?: () => PasteDest;
  /** Clear all pane selections after clipboard stage / transfer. */
  clearAllSelections?: () => void;
  /** After move/copy/paste — reload panes, etc. */
  onAfterTransfer?: () => void | Promise<void>;
}

/** Shared helpers used by paste / relocate / transfer-plan runners. */
export function fileActionsHelpers(deps: FileActionsDeps) {
  const pasteDest = (): PasteDest =>
    deps.getPasteDest?.() ?? {
      path: deps.dav.path.value,
      serverId: deps.activeServerId(),
    };
  const afterTransfer = async () => {
    await deps.onAfterTransfer?.();
  };
  const clearSelections = () => {
    deps.selection.clear();
    deps.clearAllSelections?.();
  };
  return { pasteDest, afterTransfer, clearSelections };
}
