import type { DavResource } from '@webdav-client/core';
import { dropBlockedReason } from '../useDragTransfer.js';
import { t } from '../../i18n/index.js';
import type { FileActionsDeps } from './fileActionsTypes.js';
import { fileActionsHelpers } from './fileActionsTypes.js';
import { enqueueTransferJobs } from './fileActionsEnqueue.js';

export function requestRelocateMove(deps: FileActionsDeps, item: DavResource): void {
  deps.relocate.value = { open: true, mode: 'move', items: [item] };
}

export function requestRelocateSelection(deps: FileActionsDeps): void {
  const list = deps.selection.selectedItems(deps.listingItems.value);
  if (!list.length) return;
  deps.relocate.value = { open: true, mode: 'move', items: list };
}

export function relocateCancel(deps: FileActionsDeps): void {
  deps.relocate.value = { open: false, mode: 'move', items: [] };
}

export async function relocateApply(
  deps: FileActionsDeps,
  payload: { destFolder: string; mode: 'move' | 'copy' },
): Promise<void> {
  const { dav, dialogs, toast, selection } = deps;
  const { afterTransfer, clearSelections } = fileActionsHelpers(deps);
  const list = deps.relocate.value.items;
  const mode = payload.mode;
  const destFolder = payload.destFolder;
  if (!list.length) {
    relocateCancel(deps);
    return;
  }
  const blocked = dropBlockedReason(list, destFolder, { mode });
  if (blocked) {
    toast.error(blocked);
    return;
  }
  relocateCancel(deps);

  const client = dav.session.value?.client;
  const sid = deps.activeServerId();
  if (client && enqueueTransferJobs(deps, {
    entries: list,
    srcClient: client,
    destClient: client,
    destFolder,
    mode,
    srcServerId: sid,
    destServerId: sid,
    onDone: async () => {
      clearSelections();
      await afterTransfer();
    },
  })) {
    return;
  }

  // Fallback when queue is unavailable.
  const results = await dav.transferWithConflicts(
    list,
    destFolder,
    mode,
    dialogs.pickAction,
  );
  const done = results.filter((r) => r.result === 'done');
  for (const failed of results.filter((r) => r.result === 'error')) {
    toast.error(`${failed.entry.name}: ${failed.error}`);
  }
  if (done.length) {
    toast.show(
      mode === 'move'
        ? done.length === 1
          ? t('Moved “%s”', done[0]!.entry.name)
          : t('Moved %d items', done.length)
        : done.length === 1
          ? t('Copied “%s”', done[0]!.entry.name)
          : t('Copied %d items', done.length),
    );
    selection.clear();
    await afterTransfer();
  } else if (dav.error.value) {
    toast.error(dav.error.value);
  }
}
