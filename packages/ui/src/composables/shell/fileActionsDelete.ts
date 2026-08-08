import type { DavClient } from '@webdav-client/core';
import { confirmDelete } from '../../dav/transferOps.js';
import type { AskAction, AskConfirm } from '../useDialogs.js';
import type { useCrossServerQueue } from '../useCrossServerQueue.js';

export interface DeleteBatchDeps {
  confirm: AskConfirm;
  pickAction: AskAction;
  queue?: ReturnType<typeof useCrossServerQueue> | null;
  adaptBrowserPut?: (
    url: string,
    headers: Record<string, string>,
  ) => { url: string; headers: Record<string, string> };
}

/**
 * Confirm + enqueue a single TransferDock row for the whole delete batch.
 * @returns `'queued'` | `'canceled'` | `'fallback'` (no queue — caller runs sync delete).
 */
export async function enqueueDeleteBatch(
  deps: DeleteBatchDeps,
  opts: {
    client: DavClient;
    items: Array<{ path: string; name: string; isDir: boolean }>;
    onDone?: () => void | Promise<void>;
  },
): Promise<'queued' | 'canceled' | 'fallback'> {
  if (!opts.items.length) return 'canceled';
  if (!(await confirmDelete(deps.confirm, opts.items))) return 'canceled';
  if (!deps.queue) return 'fallback';

  deps.queue.configure({
    pickAction: deps.pickAction,
    onDone: opts.onDone,
    adaptBrowserPut: deps.adaptBrowserPut,
  });
  deps.queue.enqueueDelete({
    client: opts.client,
    items: opts.items.map((i) => ({
      path: i.path,
      name: i.name,
      isDir: i.isDir,
    })),
  });
  return 'queued';
}
