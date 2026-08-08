import type { DavResource } from '@webdav-client/core';
import type { TransferMode } from '../useDragTransfer.js';
import { runCrossServerTransferPlan } from '../../dav/crossServerTransfer.js';
import { runTransferPlan } from '../../dav/conflictTransfer.js';
import { t } from '../../i18n/index.js';
import type { DragDropMeta } from '../useDragTransfer.js';
import type { FileActionsDeps } from './fileActionsTypes.js';
import { fileActionsHelpers } from './fileActionsTypes.js';
import { enqueueTransferJobs } from './fileActionsEnqueue.js';

/** Drag-and-drop entry point — opens the transfer sheet instead of a plain confirm. */
export function openTransferPlan(
  deps: FileActionsDeps,
  list: DavResource[],
  destPath: string,
  mode: TransferMode,
  meta?: DragDropMeta,
): void {
  if (!list.length) return;
  const srcServerId = meta?.srcServerId ?? deps.activeServerId();
  const destServerId = meta?.destServerId ?? deps.activeServerId();
  deps.transferPlan.value = {
    open: true,
    entries: list,
    destFolder: destPath,
    mode,
    canMove: true,
    canCopy: true,
    srcServerId,
    destServerId,
  };
}

export function transferPlanCancel(deps: FileActionsDeps): void {
  deps.transferPlan.value = { ...deps.transferPlan.value, open: false };
}

export async function transferPlanApply(
  deps: FileActionsDeps,
  payload: { mode: 'move' | 'copy'; entries: DavResource[] },
): Promise<void> {
  const { dav, dialogs, toast, activeServerId, getClientFor } = deps;
  const { afterTransfer, clearSelections } = fileActionsHelpers(deps);
  const destFolder = deps.transferPlan.value.destFolder;
  const srcServerId = deps.transferPlan.value.srcServerId ?? activeServerId();
  const destServerId = deps.transferPlan.value.destServerId ?? activeServerId();
  transferPlanCancel(deps);
  if (!payload.entries.length) return;

  const finish = async () => {
    clearSelections();
    await afterTransfer();
  };

  const cross = !!srcServerId && !!destServerId && srcServerId !== destServerId;
  if (cross) {
    const srcClient = await getClientFor(srcServerId);
    const destClient =
      destServerId === activeServerId() && dav.session.value
        ? dav.session.value.client
        : await getClientFor(destServerId);
    if (!srcClient || !destClient) {
      toast.error(t('Source server is unavailable.'));
      return;
    }
    if (
      enqueueTransferJobs(deps, {
        entries: payload.entries,
        srcClient,
        destClient,
        destFolder,
        mode: payload.mode,
        srcServerId,
        destServerId,
        onDone: finish,
      })
    ) {
      return;
    }
    toast.show(
      payload.entries.length === 1
        ? t('Copying “%s” between servers…', payload.entries[0]!.name)
        : t('Copying %d items between servers…', payload.entries.length),
    );
    const results = await runCrossServerTransferPlan(
      {
        srcClient,
        destClient,
        pickAction: dialogs.pickAction,
        deleteSource: payload.mode === 'move',
        confirmLarge: (message) =>
          dialogs.confirm(message, {
            title: t('Large file'),
            okLabel: t('Keep going'),
            cancelLabel: t('Cancel'),
            icon: 'warning',
          }),
        adaptBrowserPut: deps.adaptBrowserPut,
      },
      payload.entries,
      destFolder,
      payload.mode,
    );
    const done = results.filter((r) => r.result === 'done');
    for (const failed of results.filter((r) => r.result === 'error')) {
      toast.error(`${failed.entry.name}: ${failed.error}`);
    }
    if (done.length) {
      toast.show(
        payload.mode === 'move'
          ? done.length === 1
            ? t('Moved “%s”', done[0]!.entry.name)
            : t('Moved %d items', done.length)
          : done.length === 1
            ? t('Copied “%s”', done[0]!.entry.name)
            : t('Copied %d items', done.length),
      );
    }
    await finish();
    return;
  }

  const destClient =
    destServerId === activeServerId() && dav.session.value
      ? dav.session.value.client
      : destServerId
        ? await getClientFor(destServerId)
        : null;
  if (!destClient) {
    toast.error(t('Source server is unavailable.'));
    return;
  }
  if (
    enqueueTransferJobs(deps, {
      entries: payload.entries,
      srcClient: destClient,
      destClient,
      destFolder,
      mode: payload.mode,
      srcServerId: destServerId,
      destServerId,
      onDone: finish,
    })
  ) {
    return;
  }

  const results =
    destServerId === activeServerId()
      ? await dav.transferWithConflicts(
          payload.entries,
          destFolder,
          payload.mode,
          dialogs.pickAction,
        )
      : await runTransferPlan(
          {
            client: destClient,
            pickAction: dialogs.pickAction,
            path: destFolder,
            busy: dav.busy,
            error: dav.error,
            refresh: async () => {},
          },
          payload.entries,
          destFolder,
          payload.mode,
        );

  const done = results.filter((r) => r.result === 'done');
  for (const failed of results.filter((r) => r.result === 'error')) {
    toast.error(`${failed.entry.name}: ${failed.error}`);
  }
  if (done.length) {
    toast.show(
      payload.mode === 'move'
        ? done.length === 1
          ? t('Moved “%s”', done[0]!.entry.name)
          : t('Moved %d items', done.length)
        : done.length === 1
          ? t('Copied “%s”', done[0]!.entry.name)
          : t('Copied %d items', done.length),
    );
  }
  await finish();
}
