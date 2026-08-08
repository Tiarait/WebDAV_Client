import type { Ref } from 'vue';
import { joinPath, pathBasename, type DavClient } from '@webdav-client/core';
import { t } from '../i18n/index.js';
import type { AskAction } from '../composables/useDialogs.js';
import { ensureDirPath, opPath, type DavPathLike } from './paths.js';
import { withBusy } from './runBusy.js';

export type TransferMode = 'move' | 'copy';
export type TransferResult = 'done' | 'skipped' | 'error';

/** Minimal shape a transfer source needs — satisfied by `DavResource` and `ClipboardEntry`. */
export interface TransferItem extends DavPathLike {
  name: string;
}

export interface TransferOutcome {
  entry: TransferItem;
  result: TransferResult;
  error?: string;
}

/** Shared context the conflict-aware transfer needs — a thin slice of useDavSession's state. */
export interface ConflictTransferCtx {
  client: DavClient;
  pickAction: AskAction;
  path: string;
  busy: Ref<boolean>;
  error: Ref<string | null>;
  refresh: (client: DavClient, path: string) => Promise<void>;
}

/** Pred `suggestRename`: "name.ext" -> "name (1).ext". */
export function suggestRename(name: string, attempt: number): string {
  const dot = name.lastIndexOf('.');
  if (dot > 0 && dot < name.length - 1) {
    return `${name.slice(0, dot)} (${attempt})${name.slice(dot)}`;
  }
  return `${name} (${attempt})`;
}

function pathKey(p: string): string {
  return p.replace(/\/+$/, '') || '/';
}

/** First free "name (n).ext" under `folder`. */
export async function nextFreePath(
  client: DavClient,
  folder: string,
  name: string,
  isDir: boolean,
): Promise<string | null> {
  for (let attempt = 1; attempt < 100; attempt += 1) {
    const alt = ensureDirPath(joinPath(folder, suggestRename(name, attempt)), isDir);
    if (!(await client.exists(alt))) return alt;
  }
  return null;
}

async function resolveConflict(
  client: DavClient,
  entry: TransferItem,
  destPath: string,
  folder: string,
  pickAction: AskAction,
  opts?: { allowReplace?: boolean; message?: string },
): Promise<{ destPath: string; overwrite: boolean } | null> {
  const allowReplace = opts?.allowReplace !== false;
  const actions = allowReplace
    ? [
        { id: 'skip', label: t('Skip') },
        { id: 'rename', label: t('Rename') },
        { id: 'replace', label: t('Replace'), primary: true },
      ]
    : [
        { id: 'skip', label: t('Cancel') },
        { id: 'rename', label: t('Rename'), primary: true },
      ];
  const action = await pickAction(
    opts?.message ?? t('File "%s" already exists in destination.', entry.name),
    {
      title: t('File exists'),
      icon: 'warning',
      actions,
    },
  );
  if (!action || action === 'skip') return null;
  if (action === 'replace') {
    if (!allowReplace) return null;
    return { destPath, overwrite: true };
  }
  const alt = await nextFreePath(client, folder, entry.name, entry.isDir);
  return alt ? { destPath: alt, overwrite: false } : null;
}

/** Move/copy one entry into `destFolder`, resolving name conflicts via `pickAction`. */
export async function transferEntry(
  client: DavClient,
  entry: TransferItem,
  destFolder: string,
  mode: TransferMode,
  pickAction: AskAction,
  opts?: {
    signal?: AbortSignal;
    onProgress?: (pct: number) => void;
  },
): Promise<TransferOutcome> {
  const folder = destFolder.endsWith('/') ? destFolder : `${destFolder}/`;
  let destPath = ensureDirPath(
    joinPath(folder, pathBasename(entry.path) || entry.name),
    entry.isDir,
  );
  const signal = opts?.signal;
  const onProgress = opts?.onProgress;
  try {
    if (signal?.aborted) return { entry, result: 'skipped' };
    onProgress?.(10);
    const samePath = pathKey(opPath(entry)) === pathKey(destPath);

    // MOVE onto self is a no-op.
    if (samePath && mode === 'move') {
      return { entry, result: 'skipped' };
    }

    let overwrite = false;

    // COPY onto the same path truncates / zeros the file on many servers —
    // never overwrite; require a new name (or cancel).
    if (samePath && mode === 'copy') {
      const resolved = await resolveConflict(client, entry, destPath, folder, pickAction, {
        allowReplace: false,
        message: t(
          '"%s" is already in this folder. Choose a new name to copy, or cancel.',
          entry.name,
        ),
      });
      if (!resolved) return { entry, result: 'skipped' };
      destPath = resolved.destPath;
    } else if (await client.exists(destPath, signal)) {
      if (signal?.aborted) return { entry, result: 'skipped' };
      const resolved = await resolveConflict(client, entry, destPath, folder, pickAction, {
        allowReplace: true,
      });
      if (!resolved) return { entry, result: 'skipped' };
      destPath = resolved.destPath;
      overwrite = resolved.overwrite;
    }

    // Final guard — never COPY/MOVE onto the exact same href.
    if (pathKey(opPath(entry)) === pathKey(destPath)) {
      return { entry, result: 'skipped' };
    }

    if (signal?.aborted) return { entry, result: 'skipped' };
    onProgress?.(35);
    if (mode === 'move') {
      await client.move(opPath(entry), destPath, { overwrite, signal });
    } else {
      await client.copy(opPath(entry), destPath, { overwrite, signal });
    }
    onProgress?.(100);
    return { entry, result: 'done' };
  } catch (e) {
    if (signal?.aborted) return { entry, result: 'skipped' };
    return { entry, result: 'error', error: e instanceof Error ? e.message : String(e) };
  }
}

/** Runs the transfer plan sequentially and refreshes the listing once done. */
export async function runTransferPlan(
  ctx: ConflictTransferCtx,
  entries: TransferItem[],
  destFolder: string,
  mode: TransferMode,
): Promise<TransferOutcome[]> {
  return withBusy(ctx.busy, ctx.error, [], async () => {
    const results: TransferOutcome[] = [];
    for (const entry of entries) {
      results.push(await transferEntry(ctx.client, entry, destFolder, mode, ctx.pickAction));
    }
    await ctx.refresh(ctx.client, ctx.path);
    return results;
  });
}
