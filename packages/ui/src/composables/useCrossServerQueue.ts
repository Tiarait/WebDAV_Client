import { computed, ref } from 'vue';
import type { DavClient } from '@webdav-client/core';
import {
  transferEntryCrossServer,
  type CrossServerTransferCtx,
} from '../dav/crossServerTransfer.js';
import type { TransferItem, TransferMode } from '../dav/conflictTransfer.js';
import { transferEntry } from '../dav/conflictTransfer.js';
import { executeDeletes } from '../dav/transferOps.js';
import { t } from '../i18n/index.js';
import {
  isTransferActiveStatus,
  isTransferFinishedStatus,
} from '../dav/transferUi.js';
import type { AskAction } from './useDialogs.js';
import { createId } from '../id.js';

export type CrossServerRowStatus =
  | 'wait'
  | 'copying'
  | 'deleting'
  | 'done'
  | 'failed'
  | 'canceled';

export interface CrossServerRow {
  id: string;
  name: string;
  /** Shown under the name — e.g. "Server A → Server B" or dest folder. */
  subPath?: string;
  status: CrossServerRowStatus;
  progress: number;
  error?: string;
  size?: number;
  startedAt?: number;
  mode: TransferMode | 'delete';
  /** DAV folder to open when the user clicks a successful copy/move row. */
  destFolder?: string;
  destServerId?: string | null;
}

export interface CrossServerEnqueueEntry {
  entry: TransferItem & { mime?: string | null; size?: number | null };
  srcClient: DavClient;
  destClient: DavClient;
  destFolder: string;
  mode: TransferMode;
  /** Short labels for the dock subtitle. */
  srcLabel?: string;
  destLabel?: string;
  destServerId?: string | null;
}

export interface DeleteBatchEnqueue {
  client: DavClient;
  items: Array<{ path: string; name: string; isDir: boolean }>;
}

type QueueJob =
  | { type: 'xfer'; job: CrossServerEnqueueEntry }
  | { type: 'delete'; job: DeleteBatchEnqueue };

function sameServerJob(job: CrossServerEnqueueEntry): boolean {
  return (
    job.srcClient === job.destClient ||
    job.srcClient.baseUrl === job.destClient.baseUrl
  );
}

function jobSubtitle(job: CrossServerEnqueueEntry): string | undefined {
  if (job.srcLabel && job.destLabel && job.srcLabel !== job.destLabel) {
    return `${job.srcLabel} → ${job.destLabel}`;
  }
  const folder = job.destFolder.endsWith('/')
    ? job.destFolder
    : `${job.destFolder}/`;
  return folder === '/' ? undefined : `→ ${folder}`;
}

/**
 * Transfer queue shown in TransferDock (kind `xfer`).
 * Cross-server: GET→PUT with byte progress. Same-server: native COPY/MOVE
 * (pulsed progress — servers rarely report COPY bytes).
 */
export function useCrossServerQueue() {
  const visible = ref(false);
  const collapsed = ref(false);
  const rows = ref<CrossServerRow[]>([]);
  const busy = ref(false);
  const canceling = ref(false);
  const expandRequest = ref(0);

  const controllers = new Map<string, AbortController>();
  const jobsById = new Map<string, QueueJob>();
  let canceled = false;
  let chain: Promise<void> = Promise.resolve();
  let pickAction: AskAction | null = null;
  let confirmLarge:
    | ((message: string) => Promise<boolean>)
    | null = null;
  let onDone: (() => void | Promise<void>) | null = null;
  let adaptBrowserPut:
    | ((
        url: string,
        headers: Record<string, string>,
      ) => { url: string; headers: Record<string, string> })
    | null = null;

  const hasActive = computed(() => rows.value.some((r) => isTransferActiveStatus(r.status)));
  const hasFinished = computed(() =>
    rows.value.some((r) => isTransferFinishedStatus(r.status)),
  );

  function patchRow(id: string, patch: Partial<CrossServerRow>) {
    const i = rows.value.findIndex((r) => r.id === id);
    if (i < 0) return;
    rows.value[i] = { ...rows.value[i]!, ...patch };
  }

  function open(opts: { expanded?: boolean } = {}) {
    visible.value = true;
    collapsed.value = false;
    if (opts.expanded) expandRequest.value += 1;
  }

  function configure(opts: {
    pickAction: AskAction;
    confirmLarge?: (message: string) => Promise<boolean>;
    onDone?: () => void | Promise<void>;
    adaptBrowserPut?: (
      url: string,
      headers: Record<string, string>,
    ) => { url: string; headers: Record<string, string> };
  }) {
    pickAction = opts.pickAction;
    confirmLarge = opts.confirmLarge ?? null;
    onDone = opts.onDone ?? null;
    adaptBrowserPut = opts.adaptBrowserPut ?? null;
  }

  function startPulse(id: string, signal: AbortSignal): () => void {
    let p = 12;
    const timer = window.setInterval(() => {
      if (signal.aborted) return;
      p = Math.min(90, p + Math.max(1.5, (90 - p) * 0.07));
      patchRow(id, {
        status: 'copying',
        progress: Math.round(p),
      });
    }, 450);
    return () => window.clearInterval(timer);
  }

  async function runOne(id: string): Promise<void> {
    const stored = jobsById.get(id);
    if (!stored) {
      patchRow(id, { status: 'failed', error: 'Missing transfer context', progress: 0 });
      return;
    }
    if (canceled) {
      patchRow(id, { status: 'canceled', progress: 0 });
      return;
    }
    const ac = new AbortController();
    controllers.set(id, ac);

    if (stored.type === 'delete') {
      const items = stored.job.items;
      patchRow(id, {
        status: 'deleting',
        progress: 2,
        error: undefined,
        startedAt: Date.now(),
      });
      try {
        const { ok, failed } = await executeDeletes(stored.job.client, items, {
          signal: ac.signal,
          onProgress: (done, total) => {
            if (ac.signal.aborted) return;
            patchRow(id, {
              status: 'deleting',
              progress: Math.max(2, Math.min(99, Math.round((done / total) * 100))),
              subPath: t('%d of %d', done, total),
            });
          },
        });
        if (ac.signal.aborted || canceled) {
          patchRow(id, { status: 'canceled', progress: 0 });
          return;
        }
        if (ok > 0 && failed.length === 0) {
          patchRow(id, { status: 'done', progress: 100, subPath: undefined });
        } else if (ok > 0) {
          patchRow(id, {
            status: 'done',
            progress: 100,
            error: failed.map((f) => `${f.name}: ${f.error}`).join('; '),
            subPath: t('%d of %d', ok, items.length),
          });
        } else {
          patchRow(id, {
            status: 'failed',
            progress: 0,
            error: failed[0]?.error || 'Delete failed',
          });
        }
      } catch (e) {
        if (ac.signal.aborted || canceled) {
          patchRow(id, { status: 'canceled', progress: 0 });
          return;
        }
        patchRow(id, {
          status: 'failed',
          progress: 0,
          error: e instanceof Error ? e.message : String(e),
        });
      } finally {
        controllers.delete(id);
      }
      return;
    }

    const job = stored.job;
    if (!pickAction) {
      patchRow(id, { status: 'failed', error: 'Missing transfer context', progress: 0 });
      return;
    }
    patchRow(id, {
      status: 'copying',
      progress: 5,
      error: undefined,
      startedAt: Date.now(),
    });

    const stopPulse = sameServerJob(job) ? startPulse(id, ac.signal) : null;

    try {
      let outcome;
      if (sameServerJob(job)) {
        outcome = await transferEntry(
          job.destClient,
          job.entry,
          job.destFolder,
          job.mode,
          pickAction,
          { signal: ac.signal },
        );
      } else {
        const ctx: CrossServerTransferCtx = {
          srcClient: job.srcClient,
          destClient: job.destClient,
          pickAction,
          deleteSource: job.mode === 'move',
          signal: ac.signal,
          confirmLarge: confirmLarge ?? undefined,
          adaptBrowserPut: adaptBrowserPut ?? undefined,
          onProgress: (pct) => {
            if (ac.signal.aborted) return;
            patchRow(id, {
              status: 'copying',
              progress: Math.max(1, Math.min(99, Math.round(pct))),
            });
          },
        };
        outcome = await transferEntryCrossServer(
          ctx,
          job.entry,
          job.destFolder,
          job.mode,
        );
      }
      if (ac.signal.aborted || canceled) {
        patchRow(id, { status: 'canceled', progress: 0 });
        return;
      }
      if (outcome.result === 'done') {
        patchRow(id, { status: 'done', progress: 100 });
      } else if (outcome.result === 'skipped') {
        patchRow(id, { status: 'canceled', progress: 0 });
      } else {
        patchRow(id, {
          status: 'failed',
          progress: 0,
          error: outcome.error || 'Transfer failed',
        });
      }
    } catch (e) {
      if (ac.signal.aborted || canceled) {
        patchRow(id, { status: 'canceled', progress: 0 });
        return;
      }
      patchRow(id, {
        status: 'failed',
        progress: 0,
        error: e instanceof Error ? e.message : String(e),
      });
    } finally {
      stopPulse?.();
      controllers.delete(id);
    }
  }

  function enqueue(list: CrossServerEnqueueEntry[]) {
    if (!list.length) return;
    canceled = false;
    canceling.value = false;
    open({ expanded: true });
    const ids: string[] = [];
    for (const job of list) {
      const id = createId();
      ids.push(id);
      jobsById.set(id, { type: 'xfer', job });
      rows.value = [
        ...rows.value,
        {
          id,
          name: job.entry.name,
          subPath: jobSubtitle(job),
          status: 'wait',
          progress: 0,
          size: job.entry.size ?? undefined,
          mode: job.mode,
          destFolder: job.destFolder,
          destServerId: job.destServerId ?? null,
        },
      ];
    }
    chain = chain.then(async () => {
      busy.value = true;
      try {
        for (const id of ids) {
          if (canceled) break;
          await runOne(id);
        }
        if (onDone && rows.value.some((r) => r.status === 'done')) {
          await onDone();
        }
      } finally {
        busy.value = false;
        canceling.value = false;
      }
    });
  }

  /** One dock row for the whole delete batch (progress = items finished). */
  function enqueueDelete(batch: DeleteBatchEnqueue) {
    if (!batch.items.length) return;
    canceled = false;
    canceling.value = false;
    open({ expanded: true });
    const id = createId();
    jobsById.set(id, { type: 'delete', job: batch });
    const name =
      batch.items.length === 1
        ? t('Deleting “%s”', batch.items[0]!.name)
        : t('Deleting %d items', batch.items.length);
    rows.value = [
      ...rows.value,
      {
        id,
        name,
        status: 'wait',
        progress: 0,
        mode: 'delete',
      },
    ];
    chain = chain.then(async () => {
      busy.value = true;
      try {
        if (!canceled) await runOne(id);
        if (onDone && rows.value.some((r) => r.id === id && r.status === 'done')) {
          await onDone();
        }
      } finally {
        busy.value = false;
        canceling.value = false;
      }
    });
  }

  function cancel() {
    canceled = true;
    canceling.value = true;
    for (const ac of controllers.values()) ac.abort();
    for (const row of rows.value) {
      if (isTransferActiveStatus(row.status)) {
        patchRow(row.id, { status: 'canceled', progress: 0 });
      }
    }
  }

  function cancelOne(id: string) {
    controllers.get(id)?.abort();
    const row = rows.value.find((r) => r.id === id);
    if (row && isTransferActiveStatus(row.status)) {
      patchRow(id, { status: 'canceled', progress: 0 });
    }
  }

  function removeOne(id: string) {
    cancelOne(id);
    jobsById.delete(id);
    rows.value = rows.value.filter((r) => r.id !== id);
  }

  function clearFinished() {
    const keep = new Set(
      rows.value.filter((r) => isTransferActiveStatus(r.status)).map((r) => r.id),
    );
    for (const id of [...jobsById.keys()]) {
      if (!keep.has(id)) jobsById.delete(id);
    }
    rows.value = rows.value.filter((r) => keep.has(r.id));
  }

  /** Hide dock and abort any in-flight cross-server jobs (same as upload/download close). */
  function close() {
    if (hasActive.value) {
      cancel();
    }
    visible.value = false;
    collapsed.value = false;
    canceling.value = false;
    busy.value = false;
    rows.value = [];
    jobsById.clear();
    controllers.clear();
    // Next enqueue() resets `canceled`; keep it true so a dangling chain exits early.
  }

  async function retry(id: string) {
    const stored = jobsById.get(id);
    if (!stored) return;
    patchRow(id, { status: 'wait', progress: 0, error: undefined });
    chain = chain.then(async () => {
      busy.value = true;
      try {
        await runOne(id);
        if (onDone) await onDone();
      } finally {
        busy.value = false;
      }
    });
  }

  return {
    visible,
    collapsed,
    rows,
    busy,
    canceling,
    expandRequest,
    hasActive,
    hasFinished,
    open,
    close,
    configure,
    enqueue,
    enqueueDelete,
    cancel,
    cancelOne,
    removeOne,
    clearFinished,
    retry,
  };
}
