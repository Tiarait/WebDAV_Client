import { computed, ref } from 'vue';
import type { Platform } from '@webdav-client/platform-api';
import { isTransferActiveStatus, isTransferFinishedStatus } from '../dav/transferUi.js';
import {
  downloadErrorMessage,
  isAbortError,
  nextDownloadId,
  type DownloadRow,
  type DownloadSource,
} from '../dav/downloadQueue.js';

export type { DownloadRow, DownloadSource };

/**
 * Download queue for the transfer dock.
 * Desktop DAV files use `shell.downloadUrlToFile` (Rust streams to disk).
 * Web / archives fall back to Blob + `saveLocalFile`.
 */
export function useDownloadQueue(platform: Platform) {
  const visible = ref(false);
  const collapsed = ref(false);
  const rows = ref<DownloadRow[]>([]);
  const busy = ref(false);
  const canceling = ref(false);

  const controllers = new Map<string, AbortController>();
  const sourcesById = new Map<string, DownloadSource>();
  let canceled = false;
  let chain: Promise<void> = Promise.resolve();

  const hasActive = computed(() => rows.value.some((r) => isTransferActiveStatus(r.status)));
  const hasFinished = computed(() =>
    rows.value.some((r) => isTransferFinishedStatus(r.status)),
  );
  const activeCount = computed(
    () => rows.value.filter((r) => isTransferActiveStatus(r.status)).length,
  );
  const overallProgress = computed(() => {
    const active = rows.value.filter((r) => isTransferActiveStatus(r.status));
    if (!active.length) return 0;
    return Math.round(active.reduce((s, r) => s + r.progress, 0) / active.length);
  });

  function patchRow(id: string, patch: Partial<DownloadRow>) {
    const i = rows.value.findIndex((r) => r.id === id);
    if (i < 0) return;
    rows.value[i] = { ...rows.value[i]!, ...patch };
  }

  async function runOne(source: DownloadSource, id: string): Promise<void> {
    if (canceled) {
      patchRow(id, { status: 'canceled', progress: 0 });
      return;
    }
    const row = rows.value.find((r) => r.id === id);
    if (!row || row.status === 'canceled') return;

    const ac = new AbortController();
    controllers.set(id, ac);
    patchRow(id, {
      status: 'downloading',
      progress: 0,
      error: undefined,
      startedAt: Date.now(),
    });
    try {
      const native = platform.shell.downloadUrlToFile;
      if (native && source.remote) {
        patchRow(id, { status: 'saving', progress: 1 });
        const saved = await native({
          url: source.remote.url,
          headers: source.remote.headers,
          fileName: source.name,
          onProgress(pct: number) {
            if (ac.signal.aborted) return;
            patchRow(id, {
              status: pct >= 100 ? 'saving' : 'downloading',
              progress: Math.max(1, Math.min(99, pct)),
            });
          },
        });
        if (canceled || ac.signal.aborted) {
          patchRow(id, { status: 'canceled', progress: 0 });
          return;
        }
        if (!saved) {
          patchRow(id, { status: 'canceled', progress: 0 });
          return;
        }
        patchRow(id, { status: 'done', progress: 100 });
        return;
      }

      if (!source.load) {
        throw new Error('Download source has no loader');
      }
      const blob = await source.load((pct) => {
        if (!ac.signal.aborted) patchRow(id, { progress: pct });
      }, ac.signal);
      if (canceled || ac.signal.aborted) {
        patchRow(id, { status: 'canceled', progress: 0 });
        return;
      }
      patchRow(id, { status: 'saving', progress: 99 });
      const saved = await platform.shell.saveLocalFile(source.name, blob);
      if (!saved) {
        patchRow(id, { status: 'canceled', progress: 0 });
        return;
      }
      patchRow(id, { status: 'done', progress: 100 });
    } catch (e) {
      if (isAbortError(e) || canceled || ac.signal.aborted) {
        patchRow(id, { status: 'canceled', progress: 0 });
      } else {
        patchRow(id, {
          status: 'failed',
          progress: 0,
          error: downloadErrorMessage(e) || String(e),
        });
      }
    } finally {
      controllers.delete(id);
    }
  }

  function enqueue(sources: DownloadSource | DownloadSource[]): void {
    const list = Array.isArray(sources) ? sources : [sources];
    if (!list.length) return;
    visible.value = true;
    collapsed.value = false;
    canceling.value = false;
    canceled = false;

    const jobs = list.map((source) => {
      const id = nextDownloadId();
      sourcesById.set(id, source);
      rows.value.push({
        id,
        name: source.name,
        status: 'wait',
        progress: 0,
      });
      return { source, id };
    });

    busy.value = true;
    chain = chain.then(async () => {
      try {
        for (const job of jobs) {
          if (canceled) {
            patchRow(job.id, { status: 'canceled', progress: 0 });
            continue;
          }
          const row = rows.value.find((r) => r.id === job.id);
          if (!row || row.status === 'canceled') continue;
          await runOne(job.source, job.id);
        }
      } finally {
        busy.value = hasActive.value;
        canceling.value = false;
      }
    });
  }

  function cancelOne(id: string) {
    const row = rows.value.find((r) => r.id === id);
    if (!row || !isTransferActiveStatus(row.status)) return;
    controllers.get(id)?.abort();
    if (row.status === 'wait') {
      patchRow(id, { status: 'canceled', progress: 0 });
    }
  }

  function cancel() {
    if (!hasActive.value) return;
    canceling.value = true;
    canceled = true;
    for (const ac of controllers.values()) ac.abort();
    for (const row of rows.value) {
      if (row.status === 'wait') {
        patchRow(row.id, { status: 'canceled', progress: 0 });
      }
    }
  }

  function retry(id: string) {
    const source = sourcesById.get(id);
    const row = rows.value.find((r) => r.id === id);
    if (!source || !row) return;
    if (row.status !== 'failed' && row.status !== 'canceled') return;
    patchRow(id, {
      status: 'wait',
      progress: 0,
      error: undefined,
      startedAt: undefined,
    });
    visible.value = true;
    canceled = false;
    canceling.value = false;
    busy.value = true;
    chain = chain.then(async () => {
      try {
        const current = rows.value.find((r) => r.id === id);
        if (!current || current.status === 'canceled') return;
        await runOne(source, id);
      } finally {
        busy.value = hasActive.value;
        canceling.value = false;
      }
    });
  }

  function removeOne(id: string) {
    const row = rows.value.find((r) => r.id === id);
    if (!row) return;
    if (isTransferActiveStatus(row.status)) {
      cancelOne(id);
    }
    rows.value = rows.value.filter((r) => r.id !== id);
    sourcesById.delete(id);
  }

  function clearFinished() {
    rows.value = rows.value.filter((r) => isTransferActiveStatus(r.status));
    for (const id of [...sourcesById.keys()]) {
      if (!rows.value.some((r) => r.id === id)) sourcesById.delete(id);
    }
  }

  function close() {
    if (hasActive.value) {
      canceled = true;
      canceling.value = true;
      for (const ac of controllers.values()) ac.abort();
      for (const row of rows.value) {
        if (isTransferActiveStatus(row.status)) {
          patchRow(row.id, { status: 'canceled', progress: 0 });
        }
      }
    }
    visible.value = false;
    collapsed.value = false;
    rows.value = [];
    sourcesById.clear();
    controllers.clear();
    busy.value = false;
    canceling.value = false;
  }

  function toggleCollapse() {
    collapsed.value = !collapsed.value;
  }

  return {
    visible,
    collapsed,
    rows,
    busy,
    canceling,
    hasActive,
    hasFinished,
    activeCount,
    overallProgress,
    enqueue,
    cancel,
    cancelOne,
    removeOne,
    retry,
    clearFinished,
    close,
    toggleCollapse,
  };
}
