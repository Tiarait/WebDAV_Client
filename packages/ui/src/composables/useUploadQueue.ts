import { computed, ref } from 'vue';
import { joinPath, pathBasename, type DavClient } from '@webdav-client/core';
import { t } from '../i18n/index.js';
import { nextFreePath } from '../dav/conflictTransfer.js';
import { isTransferActiveStatus, isTransferFinishedStatus } from '../dav/transferUi.js';
import {
  buildEntries,
  buildPathEntries,
  runUploadPool,
  type NativePathUploadFn,
  type NativeUploadFn,
  type UploadEntry,
  type UploadPoolCtx,
  type UploadRow,
} from '../dav/uploadQueue.js';
import type { AskAction } from './useDialogs.js';
import { ensureDirSlash } from '../tree/types.js';
import { parentDirPath } from '../dav/paths.js';

export type { UploadRow } from '../dav/uploadQueue.js';

export interface UploadQueueCtx {
  client: DavClient;
  /** DAV-relative folder uploads should land under, e.g. current listing path. */
  destFolder: string;
  /** Owning server id for dock “open destination”. */
  destServerId?: string | null;
  dialogs: { pickAction: AskAction };
  /** Called once after the queue settles, if at least one file uploaded. */
  onSuccess?: () => void;
  /** Desktop: chunked PUT for browser `File` (no path). */
  nativeUpload?: NativeUploadFn;
  /** Desktop: PUT from filesystem path (OS drag-drop). */
  nativePathUpload?: NativePathUploadFn;
  /** Prefer native when `file.size >=` this (default 8 MiB; desktop often 0). */
  nativeThreshold?: number;
  /** Browser: rewrite PUT through same-origin proxy when needed. */
  adaptBrowserPut?: UploadPoolCtx['adaptBrowserPut'];
  /** Desktop: rfd open dialog instead of HTML file input. */
  pickLocalPaths?: (opts: { directory: boolean }) => Promise<string[]>;
  /** Desktop: expand picked/dropped paths into upload entries. */
  expandUploadPaths?: (
    paths: string[],
  ) => Promise<{ path: string; name: string; relativePath: string; size: number }[]>;
}

/**
 * Upload queue for the transfer dock.
 * Concurrency 3; supports per-file cancel/retry and clear finished.
 */
export function useUploadQueue() {
  const visible = ref(false);
  const collapsed = ref(false);
  const rows = ref<UploadRow[]>([]);
  const busy = ref(false);
  const canceling = ref(false);
  /** Bumped by `open({ expanded: true })` so TransferDock can expand even if already visible. */
  const expandRequest = ref(0);

  const controllers = new Map<string, AbortController>();
  const entriesById = new Map<string, UploadEntry>();
  let lastCtx: UploadQueueCtx | null = null;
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

  function patchRow(id: string, patch: Partial<UploadRow>) {
    const i = rows.value.findIndex((r) => r.id === id);
    if (i < 0) return;
    rows.value[i] = { ...rows.value[i]!, ...patch };
  }

  function entrySubPath(entry: UploadEntry): string {
    if (entry.dirParts.length) return entry.dirParts.join('/');
    return '';
  }

  function entryParentFolder(entry: UploadEntry, destFolder: string): string {
    if (entry.dirParts.length) {
      return ensureDirSlash(joinPath(destFolder, entry.dirParts.join('/')));
    }
    return ensureDirSlash(destFolder);
  }

  async function resolveConflicts(
    entries: UploadEntry[],
    ctx: UploadQueueCtx,
  ): Promise<Set<string>> {
    const skip = new Set<string>();
    const conflicts: UploadEntry[] = [];
    for (const entry of entries) {
      try {
        if (await ctx.client.exists(entry.destPath)) conflicts.push(entry);
      } catch {
        /* not fatal — treat as free */
      }
    }
    if (!conflicts.length) return skip;
    const message =
      conflicts.length === 1
        ? t('File "%s" already exists in destination.', conflicts[0]!.name)
        : t('Some files already exist in this folder. Replace all existing files?');
    const action = await ctx.dialogs.pickAction(message, {
      title: t('File exists'),
      icon: 'warning',
      actions: [
        { id: 'skip', label: t('Skip') },
        { id: 'rename', label: t('Rename') },
        { id: 'replace', label: t('Replace'), primary: true },
      ],
    });
    if (!action || action === 'skip') {
      for (const entry of conflicts) skip.add(entry.id);
      return skip;
    }
    if (action === 'rename') {
      for (const entry of conflicts) {
        const alt = await nextFreePath(
          ctx.client,
          entryParentFolder(entry, ctx.destFolder),
          entry.name,
          false,
        );
        if (!alt) {
          skip.add(entry.id);
          continue;
        }
        entry.destPath = alt;
        entry.name = pathBasename(alt) || entry.name;
      }
      return skip;
    }
    // replace — keep destPath, PUT overwrites
    return skip;
  }

  function poolOpts(ctx: UploadQueueCtx) {
    return {
      client: ctx.client,
      destFolder: ctx.destFolder,
      rows: rows.value,
      controllers,
      isCanceled: () => canceled,
      nativeUpload: ctx.nativeUpload,
      nativePathUpload: ctx.nativePathUpload,
      nativeThreshold: ctx.nativeThreshold,
      adaptBrowserPut: ctx.adaptBrowserPut,
    };
  }

  async function runEntries(entries: UploadEntry[], ctx: UploadQueueCtx): Promise<void> {
    if (!entries.length) return;
    visible.value = true;
    collapsed.value = false;
    canceling.value = false;
    canceled = false;
    lastCtx = ctx;

    await new Promise<void>((r) => {
      window.setTimeout(r, 0);
    });

    const skip = await resolveConflicts(entries, ctx);

    for (const entry of entries) {
      entriesById.set(entry.id, entry);
    }

    const newRows: UploadRow[] = entries.map((entry) => ({
      id: entry.id,
      name: entry.name,
      subPath: entrySubPath(entry),
      status: skip.has(entry.id) ? 'canceled' : 'wait',
      progress: 0,
      size: entry.size > 0 ? entry.size : undefined,
      destFolder: parentDirPath(entry.destPath) || ensureDirSlash(ctx.destFolder),
      destServerId: ctx.destServerId ?? null,
    }));
    rows.value.push(...newRows);

    const runnable = entries.filter((e) => !skip.has(e.id));
    if (!runnable.length) return;

    busy.value = true;
    chain = chain.then(async () => {
      try {
        const { succeeded } = await runUploadPool(runnable, poolOpts(ctx));
        if (succeeded > 0) ctx.onSuccess?.();
      } finally {
        busy.value = hasActive.value;
        canceling.value = false;
      }
    });
    await chain;
  }

  async function enqueue(files: FileList | File[], ctx: UploadQueueCtx): Promise<void> {
    const list = Array.from(files ?? []);
    if (!list.length) return;
    await runEntries(buildEntries(list, ctx.destFolder), ctx);
  }

  async function enqueuePaths(
    items: { path: string; name: string; relativePath: string; size: number }[],
    ctx: UploadQueueCtx,
  ): Promise<void> {
    if (!items.length) return;
    await runEntries(buildPathEntries(items, ctx.destFolder), ctx);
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
    if (!hasActive.value) {
      close();
      return;
    }
    canceled = true;
    canceling.value = true;
    for (const controller of controllers.values()) controller.abort();
    for (const row of rows.value) {
      if (row.status === 'wait') {
        patchRow(row.id, { status: 'canceled', progress: 0 });
      }
    }
  }

  async function retry(id: string) {
    const entry = entriesById.get(id);
    const ctx = lastCtx;
    const row = rows.value.find((r) => r.id === id);
    if (!entry || !ctx || !row) return;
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
        const { succeeded } = await runUploadPool([entry], poolOpts(ctx));
        if (succeeded > 0) ctx.onSuccess?.();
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
    entriesById.delete(id);
  }

  function clearFinished() {
    rows.value = rows.value.filter((r) => isTransferActiveStatus(r.status));
    for (const id of [...entriesById.keys()]) {
      if (!rows.value.some((r) => r.id === id)) entriesById.delete(id);
    }
    // Stay open until the user closes (MEGA-style) — even if the list is empty.
  }

  function close() {
    if (hasActive.value) {
      canceled = true;
      canceling.value = true;
      for (const controller of controllers.values()) controller.abort();
      for (const row of rows.value) {
        if (isTransferActiveStatus(row.status)) {
          patchRow(row.id, { status: 'canceled', progress: 0 });
        }
      }
    }
    visible.value = false;
    collapsed.value = false;
    canceling.value = false;
    rows.value = [];
    entriesById.clear();
    busy.value = false;
  }

  function open(opts: { expanded?: boolean } = {}) {
    visible.value = true;
    collapsed.value = false;
    if (opts.expanded) expandRequest.value += 1;
  }

  function toggleCollapse() {
    collapsed.value = !collapsed.value;
  }

  async function pickWith(ctx: UploadQueueCtx, directory: boolean) {
    if (ctx.pickLocalPaths && ctx.expandUploadPaths) {
      const paths = await ctx.pickLocalPaths({ directory });
      if (!paths.length) return;
      const items = await ctx.expandUploadPaths(paths);
      if (items.length) await enqueuePaths(items, ctx);
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    if (directory) input.setAttribute('webkitdirectory', '');
    input.style.display = 'none';
    input.addEventListener('change', () => {
      if (input.files?.length) void enqueue(input.files, ctx);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  }

  function pickFiles(ctx: UploadQueueCtx) {
    void pickWith(ctx, false);
  }

  function pickFolder(ctx: UploadQueueCtx) {
    void pickWith(ctx, true);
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
    expandRequest,
    enqueue,
    enqueuePaths,
    cancel,
    cancelOne,
    removeOne,
    retry,
    clearFinished,
    close,
    open,
    toggleCollapse,
    pickFiles,
    pickFolder,
  };
}
