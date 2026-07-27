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

export async function deleteItems(
  ctx: TransferCtx,
  list: DavResource[],
): Promise<boolean> {
  if (!list.length) return false;
  const label =
    list.length === 1
      ? t('Delete “%s”?', list[0]!.name)
      : t('Delete %d items?', list.length);
  const ok = await ctx.ask(label, {
    title: t('Delete'),
    okLabel: t('Delete'),
    icon: 'delete',
    danger: true,
  });
  if (!ok) return false;
  return withBusy(ctx.busy, ctx.error, false, async () => {
    for (const item of list) {
      await ctx.client.delete(opPath(item));
    }
    await ctx.refresh(ctx.client, ctx.path);
    return true;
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
