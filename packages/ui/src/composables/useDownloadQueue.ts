import { computed, ref } from 'vue';
import type { DownloadToFileResult, Platform } from '@webdav-client/platform-api';
import { isTransferActiveStatus, isTransferFinishedStatus } from '../dav/transferUi.js';
import {
  downloadErrorMessage,
  isAbortError,
  nextDownloadId,
  type DownloadRow,
  type DownloadSource,
} from '../dav/downloadQueue.js';

export type { DownloadRow, DownloadSource };

interface ResumeState {
  bytesWritten: number;
  totalBytes: number | null;
  path?: string;
  fileHandle?: FileSystemFileHandle;
}

/**
 * Download queue for the transfer dock.
 * Desktop: `shell.downloadUrlToFile` (Rust streams to disk).
 * Web: `shell.streamDownloadToFile` (FS Access stream or browser manager).
 * Archives: capped Blob + `saveLocalFile`.
 * Failed remote downloads keep partial bytes and Retry uses HTTP Range.
 * Cancel discards the partial file (no leftover incomplete downloads).
 */
export function useDownloadQueue(platform: Platform) {
  const visible = ref(false);
  const collapsed = ref(false);
  const rows = ref<DownloadRow[]>([]);
  const busy = ref(false);
  const canceling = ref(false);

  const controllers = new Map<string, AbortController>();
  const sourcesById = new Map<string, DownloadSource>();
  const resumeById = new Map<string, ResumeState>();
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

  function rememberResume(id: string, result: DownloadToFileResult, resumable: boolean) {
    // Cancel always drops resume — partial file is deleted on cancel.
    if (result.canceled || !resumable || result.ok || result.bytesWritten <= 0) {
      resumeById.delete(id);
      return;
    }
    resumeById.set(id, {
      bytesWritten: result.bytesWritten,
      totalBytes: result.totalBytes ?? null,
      path: result.path,
      fileHandle: result.fileHandle,
    });
  }

  function applyRemoteResult(
    id: string,
    result: DownloadToFileResult,
    resumable: boolean,
  ): void {
    rememberResume(id, result, resumable);
    if (result.ok) {
      patchRow(id, { status: 'done', progress: 100 });
      return;
    }
    if (result.canceled) {
      patchRow(id, { status: 'canceled', progress: 0 });
      resumeById.delete(id);
      return;
    }
    patchRow(id, {
      status: 'failed',
      progress: progressFromResume(result),
      error: result.error || 'Download failed',
    });
  }

  function progressFromResume(result: {
    bytesWritten: number;
    totalBytes?: number | null;
  }): number {
    const total = result.totalBytes;
    if (total && total > 0 && result.bytesWritten > 0) {
      return Math.min(99, Math.round((result.bytesWritten / total) * 99));
    }
    return result.bytesWritten > 0 ? 1 : 0;
  }

  async function runOne(source: DownloadSource, id: string): Promise<void> {
    if (canceled) {
      patchRow(id, { status: 'canceled', progress: 0 });
      return;
    }
    const current = rows.value.find((r) => r.id === id);
    if (!current || current.status === 'canceled') return;

    const ac = new AbortController();
    controllers.set(id, ac);
    const resume = resumeById.get(id);
    const resumable = source.resumable !== false && !!source.remote;
    patchRow(id, {
      status: 'downloading',
      progress: resume ? progressFromResume(resume) : 0,
      error: undefined,
      startedAt: Date.now(),
    });
    try {
      const native = platform.shell.downloadUrlToFile;
      if (native && source.remote) {
        patchRow(id, { status: 'saving', progress: Math.max(1, current.progress || 1) });
        const result = await native({
          url: source.remote.url,
          headers: source.remote.headers,
          fileName: source.name,
          signal: ac.signal,
          resumePath: resumable ? resume?.path : undefined,
          resumeFrom: resumable && resume && resume.bytesWritten > 0 ? resume.bytesWritten : 0,
          onProgress(pct: number) {
            if (ac.signal.aborted) return;
            patchRow(id, {
              status: pct >= 100 ? 'saving' : 'downloading',
              progress: Math.max(1, Math.min(99, pct)),
            });
          },
        });
        if (ac.signal.aborted || canceled || result.canceled) {
          applyRemoteResult(
            id,
            {
              ...result,
              ok: false,
              canceled: true,
              bytesWritten: result.bytesWritten || resume?.bytesWritten || 0,
            },
            resumable,
          );
          return;
        }
        applyRemoteResult(id, result, resumable);
        return;
      }

      const streamWeb = platform.shell.streamDownloadToFile;
      if (streamWeb && source.remote) {
        patchRow(id, {
          status: 'downloading',
          progress: Math.max(1, resume ? progressFromResume(resume) : 1),
        });
        const result = await streamWeb({
          url: source.remote.url,
          headers: source.remote.headers,
          fileName: source.name,
          signal: ac.signal,
          fileHandle: resumable ? resume?.fileHandle : undefined,
          resumeFrom: resumable && resume && resume.bytesWritten > 0 ? resume.bytesWritten : 0,
          onProgress(pct: number) {
            if (ac.signal.aborted) return;
            patchRow(id, {
              status: pct >= 100 ? 'saving' : 'downloading',
              progress: Math.max(1, Math.min(99, pct)),
            });
          },
        });
        applyRemoteResult(id, result, resumable);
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
        patchRow(id, {
          status: 'canceled',
          progress: resumeById.get(id)
            ? progressFromResume(resumeById.get(id)!)
            : 0,
        });
      } else {
        patchRow(id, {
          status: 'failed',
          progress: resumeById.get(id)
            ? progressFromResume(resumeById.get(id)!)
            : 0,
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
      progress: resumeById.get(id)
        ? progressFromResume(resumeById.get(id)!)
        : 0,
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
    resumeById.delete(id);
  }

  function clearFinished() {
    const keep = new Set(
      rows.value.filter((r) => isTransferActiveStatus(r.status)).map((r) => r.id),
    );
    rows.value = rows.value.filter((r) => keep.has(r.id));
    for (const id of [...sourcesById.keys()]) {
      if (!keep.has(id)) {
        sourcesById.delete(id);
        resumeById.delete(id);
      }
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
    resumeById.clear();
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
