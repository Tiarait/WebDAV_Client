import type { Ref } from 'vue';
import {
  joinPath,
  pathBasename,
  pathParent,
  type DavClient,
  type DavResource,
} from '@webdav-client/core';
import { t } from '../i18n/index.js';
import type { AskConfirm } from '../composables/useDialogs.js';
import { nextFreePath } from './conflictTransfer.js';
import { ensureDirPath, opPath } from './paths.js';
import { withBusy } from './runBusy.js';

/** Shared context transfer helpers need — a thin slice of useDavSession's state. */
export interface TransferCtx {
  client: DavClient;
  ask: AskConfirm;
  path: string;
  busy: Ref<boolean>;
  error: Ref<string | null>;
  refresh: (client: DavClient, path: string) => Promise<void>;
}

export async function moveItemsTo(
  ctx: TransferCtx,
  list: DavResource[],
  destFolder: string,
): Promise<boolean> {
  if (!list.length) return false;
  const folder = destFolder.endsWith('/') ? destFolder : `${destFolder}/`;
  return withBusy(ctx.busy, ctx.error, false, async () => {
    for (const item of list) {
      const dest = ensureDirPath(
        joinPath(folder, pathBasename(item.path) || item.name),
        item.isDir,
      );
      if (opPath(item).replace(/\/+$/, '') === dest.replace(/\/+$/, '')) continue;
      if (await ctx.client.exists(dest)) {
        // Prefer transferWithConflicts for interactive rename/replace.
        throw new Error(t('File "%s" already exists in destination.', item.name));
      }
      await ctx.client.move(opPath(item), dest, { overwrite: false });
    }
    await ctx.refresh(ctx.client, ctx.path);
    return true;
  });
}

export async function copyItemsTo(
  ctx: TransferCtx,
  list: DavResource[],
  destFolder: string,
): Promise<boolean> {
  if (!list.length) return false;
  const folder = destFolder.endsWith('/') ? destFolder : `${destFolder}/`;
  return withBusy(ctx.busy, ctx.error, false, async () => {
    for (const item of list) {
      let dest = ensureDirPath(
        joinPath(folder, pathBasename(item.path) || item.name),
        item.isDir,
      );
      const srcKey = opPath(item).replace(/\/+$/, '') || '/';
      const destKey = dest.replace(/\/+$/, '') || '/';
      // COPY onto the same href truncates the file on many servers — pick a free name.
      if (srcKey === destKey) {
        const renamed = await nextFreePath(
          ctx.client,
          folder,
          pathBasename(item.path) || item.name,
          item.isDir,
        );
        if (!renamed) continue;
        dest = renamed;
      } else if (await ctx.client.exists(dest)) {
        throw new Error(t('File "%s" already exists in destination.', item.name));
      }
      await ctx.client.copy(opPath(item), dest, { overwrite: false });
    }
    await ctx.refresh(ctx.client, ctx.path);
    return true;
  });
}

export async function confirmDelete(
  ask: AskConfirm,
  list: Array<{ name: string }>,
): Promise<boolean> {
  if (!list.length) return false;
  const label =
    list.length === 1
      ? t('Delete “%s”?', list[0]!.name)
      : t('Delete %d items?', list.length);
  return ask(label, {
    title: t('Delete'),
    okLabel: t('Delete'),
    icon: 'delete',
    danger: true,
  });
}

/** Sequential DELETE — progress callback is finished count. */
export async function executeDeletes(
  client: DavClient,
  list: Array<{ path: string; name: string; isDir: boolean }>,
  opts?: {
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
  },
): Promise<{ ok: number; failed: Array<{ name: string; error: string }> }> {
  const total = list.length;
  let ok = 0;
  const failed: Array<{ name: string; error: string }> = [];
  for (let i = 0; i < list.length; i += 1) {
    if (opts?.signal?.aborted) break;
    const item = list[i]!;
    try {
      await client.delete(opPath(item), opts?.signal);
      ok += 1;
    } catch (e) {
      if (opts?.signal?.aborted) break;
      failed.push({
        name: item.name,
        error: e instanceof Error ? e.message : String(e),
      });
    }
    opts?.onProgress?.(i + 1, total);
  }
  return { ok, failed };
}

export async function deleteItems(
  ctx: TransferCtx,
  list: DavResource[],
  opts?: { alreadyConfirmed?: boolean },
): Promise<boolean> {
  if (!list.length) return false;
  if (!opts?.alreadyConfirmed && !(await confirmDelete(ctx.ask, list))) return false;
  return withBusy(ctx.busy, ctx.error, false, async () => {
    const { ok, failed } = await executeDeletes(ctx.client, list);
    if (failed.length) {
      const first = failed[0]!;
      ctx.error.value = `${first.name}: ${first.error}`;
    }
    await ctx.refresh(ctx.client, ctx.path);
    return ok > 0;
  });
}

export async function renameItemTo(
  ctx: TransferCtx,
  item: DavResource,
  nextName: string,
  options?: { overwrite?: boolean },
): Promise<boolean> {
  if (!nextName.trim() || nextName === item.name) return false;
  const parent = pathParent(item.path) || '/';
  const dest = ensureDirPath(joinPath(parent, nextName.trim()), item.isDir);
  const srcKey = opPath(item).replace(/\/+$/, '') || '/';
  const destKey = dest.replace(/\/+$/, '') || '/';
  if (srcKey === destKey) return false;
  return withBusy(ctx.busy, ctx.error, false, async () => {
    if (!options?.overwrite && (await ctx.client.exists(dest))) {
      throw new Error(t('File "%s" already exists in destination.', nextName.trim()));
    }
    await ctx.client.move(opPath(item), dest, {
      overwrite: options?.overwrite === true,
    });
    await ctx.refresh(ctx.client, ctx.path);
    return true;
  });
}
