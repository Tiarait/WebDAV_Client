import type { TransferMode } from '../useDragTransfer.js';
import { runCrossServerTransferPlan } from '../../dav/crossServerTransfer.js';
import { runTransferPlan } from '../../dav/conflictTransfer.js';
import { t } from '../../i18n/index.js';
import type { FileActionsDeps } from './fileActionsTypes.js';
import { fileActionsHelpers } from './fileActionsTypes.js';
import { enqueueTransferJobs } from './fileActionsEnqueue.js';

/** Paste — same-server COPY/MOVE, or cross-server stream copy (+ delete if cut). */
export async function runClipboardPaste(deps: FileActionsDeps): Promise<void> {
  const { dav, dialogs, toast, clipboard, activeServerId, getClientFor } = deps;
  const { pasteDest, afterTransfer, clearSelections } = fileActionsHelpers(deps);

  const clip = clipboard.state.value;
  if (!clip || !clip.entries.length) return;
  const dest = pasteDest();
  const destId = dest.serverId ?? activeServerId();
  if (!destId || !dav.session.value) return;
  const srcId = clip.entries[0]!.serverId;
  const cross = !!srcId && srcId !== destId;
  const mode: TransferMode = clip.mode === 'cut' ? 'move' : 'copy';

  if (cross && clip.mode === 'cut') {
    const okMove = await dialogs.confirm(
      t(
        'Move %d items to this server? They will be copied here, then deleted on the source server.',
        clip.entries.length,
      ),
      { title: t('Move between servers'), okLabel: t('Move'), icon: 'move', danger: true },
    );
    if (!okMove) return;
  } else {
    const okPaste = await dialogs.confirm(
      t(
        'Paste %d items here as %s?',
        clip.entries.length,
        clip.mode === 'cut' ? t('Move') : t('Copy'),
      ),
      { title: t('Paste'), okLabel: t('Paste'), icon: 'paste-here' },
    );
    if (!okPaste) return;
  }

  const finishPaste = async () => {
    clipboard.clear();
    clearSelections();
    await afterTransfer();
  };

  if (cross) {
    const srcClient = await getClientFor(srcId);
    const destClient =
      destId === activeServerId() && dav.session.value
        ? dav.session.value.client
        : await getClientFor(destId);
    if (!srcClient || !destClient) {
      toast.error(t('Source server is unavailable.'));
      return;
    }
    if (
      enqueueTransferJobs(deps, {
        entries: clip.entries,
        srcClient,
        destClient,
        destFolder: dest.path,
        mode,
        srcServerId: srcId,
        destServerId: destId,
        onDone: finishPaste,
      })
    ) {
      return;
    }
    toast.show(
      clip.entries.length === 1
        ? t('Copying “%s” between servers…', clip.entries[0]!.name)
        : t('Copying %d items between servers…', clip.entries.length),
    );
    const results = await runCrossServerTransferPlan(
      {
        srcClient,
        destClient,
        pickAction: dialogs.pickAction,
        deleteSource: clip.mode === 'cut',
        confirmLarge: (message) =>
          dialogs.confirm(message, {
            title: t('Large file'),
            okLabel: t('Keep going'),
            cancelLabel: t('Cancel'),
            icon: 'warning',
          }),
        adaptBrowserPut: deps.adaptBrowserPut,
      },
      clip.entries,
      dest.path,
      mode,
    );
    const done = results.filter((r) => r.result === 'done');
    for (const failed of results.filter((r) => r.result === 'error')) {
      toast.error(`${failed.entry.name}: ${failed.error}`);
    }
    if (done.length) {
      toast.show(
        done.length === 1
          ? t('Pasted “%s”', done[0]!.entry.name)
          : t('Pasted %d items', done.length),
      );
      clipboard.clear();
    }
    await afterTransfer();
    return;
  }

  // Same-server paste — TransferDock, not dav.busy.
  const destClient =
    destId === activeServerId() && dav.session.value
      ? dav.session.value.client
      : await getClientFor(destId);
  if (!destClient) {
    toast.error(t('Source server is unavailable.'));
    return;
  }
  if (
    enqueueTransferJobs(deps, {
      entries: clip.entries,
      srcClient: destClient,
      destClient,
      destFolder: dest.path,
      mode,
      srcServerId: destId,
      destServerId: destId,
      onDone: finishPaste,
    })
  ) {
    return;
  }

  const results =
    destId === activeServerId()
      ? await dav.transferWithConflicts(
          clip.entries,
          dest.path,
          mode,
          dialogs.pickAction,
        )
      : await runTransferPlan(
          {
            client: destClient,
            pickAction: dialogs.pickAction,
            path: dest.path,
            busy: dav.busy,
            error: dav.error,
            refresh: async () => {},
          },
          clip.entries,
          dest.path,
          mode,
        );

  const done = results.filter((r) => r.result === 'done');
  for (const failed of results.filter((r) => r.result === 'error')) {
    toast.error(`${failed.entry.name}: ${failed.error}`);
  }
  if (done.length) {
    toast.show(
      done.length === 1
        ? t('Pasted “%s”', done[0]!.entry.name)
        : t('Pasted %d items', done.length),
    );
    clipboard.clear();
  }
  await afterTransfer();
}
