import type { DavClient } from '@webdav-client/core';
import type { TransferItem, TransferMode } from '../../dav/conflictTransfer.js';
import { t } from '../../i18n/index.js';
import type { FileActionsDeps } from './fileActionsTypes.js';

function toQueueEntry(
  entry: TransferItem & { mime?: string | null; size?: number | null },
): TransferItem & { mime?: string | null; size?: number | null } {
  return {
    path: entry.isDir && !entry.path.endsWith('/') ? `${entry.path}/` : entry.path,
    name: entry.name,
    isDir: entry.isDir,
    mime: entry.mime,
    size: entry.size,
  };
}

/**
 * Enqueue same- or cross-server COPY/MOVE into TransferDock.
 * @returns true if queued (non-blocking); false if caller should run sync fallback.
 */
export function enqueueTransferJobs(
  deps: FileActionsDeps,
  opts: {
    entries: Array<TransferItem & { mime?: string | null; size?: number | null }>;
    srcClient: DavClient;
    destClient: DavClient;
    destFolder: string;
    mode: TransferMode;
    srcServerId?: string | null;
    destServerId?: string | null;
    onDone?: () => void | Promise<void>;
  },
): boolean {
  const { crossServerQueue, dialogs } = deps;
  if (!crossServerQueue || !opts.entries.length) return false;

  crossServerQueue.configure({
    pickAction: dialogs.pickAction,
    confirmLarge: (message) =>
      dialogs.confirm(message, {
        title: t('Large file'),
        okLabel: t('Keep going'),
        cancelLabel: t('Cancel'),
        icon: 'warning',
      }),
    onDone: opts.onDone,
    adaptBrowserPut: deps.adaptBrowserPut,
  });
  crossServerQueue.enqueue(
    opts.entries.map((entry) => ({
      entry: toQueueEntry(entry),
      srcClient: opts.srcClient,
      destClient: opts.destClient,
      destFolder: opts.destFolder,
      mode: opts.mode,
      srcLabel: deps.serverLabel?.(opts.srcServerId) || opts.srcServerId || undefined,
      destLabel: deps.serverLabel?.(opts.destServerId) || opts.destServerId || undefined,
      destServerId: opts.destServerId ?? null,
    })),
  );
  return true;
}
