import {
  joinPath,
  pathBasename,
  type DavClient,
  type DavResource,
} from '@webdav-client/core';
import { t } from '../i18n/index.js';
import type { AskAction } from '../composables/useDialogs.js';
import {
  nextFreePath,
  type TransferItem,
  type TransferMode,
  type TransferOutcome,
} from './conflictTransfer.js';
import { ensureDirPath, opPath } from './paths.js';

export interface CrossServerTransferCtx {
  srcClient: DavClient;
  destClient: DavClient;
  pickAction: AskAction;
  /** After successful copy on cross-server "move". */
  deleteSource?: boolean;
}

async function resolveDestConflict(
  destClient: DavClient,
  entry: TransferItem,
  destPath: string,
  folder: string,
  pickAction: AskAction,
): Promise<{ destPath: string; overwrite: boolean } | null> {
  const action = await pickAction(t('File "%s" already exists in destination.', entry.name), {
    title: t('File exists'),
    icon: 'warning',
    actions: [
      { id: 'skip', label: t('Skip') },
      { id: 'rename', label: t('Rename') },
      { id: 'replace', label: t('Replace'), primary: true },
    ],
  });
  if (!action || action === 'skip') return null;
  if (action === 'replace') return { destPath, overwrite: true };
  const alt = await nextFreePath(destClient, folder, entry.name, entry.isDir);
  return alt ? { destPath: alt, overwrite: false } : null;
}

async function copyFile(
  src: DavClient,
  dest: DavClient,
  srcPath: string,
  destPath: string,
  overwrite: boolean,
  mime: string | null,
): Promise<void> {
  const res = await src.get(srcPath);
  const blob = await res.blob();
  await dest.put(destPath, blob, {
    overwrite,
    contentType: mime || res.headers.get('content-type') || undefined,
  });
}

async function ensureDestDir(dest: DavClient, destPath: string, overwrite: boolean): Promise<void> {
  const path = ensureDirPath(destPath, true);
  if (await dest.exists(path)) {
    if (!overwrite) return;
    return;
  }
  try {
    await dest.mkcol(path);
  } catch (e) {
    /* 405/409 = already exists on many servers */
    if (!(await dest.exists(path))) throw e;
  }
}

/** Recursively copy one resource from src → dest (different DAV roots). */
async function copyEntryTree(
  src: DavClient,
  dest: DavClient,
  entry: TransferItem & { mime?: string | null },
  destPath: string,
  overwrite: boolean,
): Promise<void> {
  const srcPath = opPath(entry);
  if (!entry.isDir) {
    await copyFile(src, dest, srcPath, destPath, overwrite, entry.mime ?? null);
    return;
  }
  await ensureDestDir(dest, destPath, overwrite);
  const listing = await src.list(srcPath, 1);
  const children = listing.items.filter((i) => {
    const a = i.path.replace(/\/+$/, '');
    const b = srcPath.replace(/\/+$/, '');
    return a !== b;
  });
  for (const child of children) {
    const childDest = ensureDirPath(
      joinPath(destPath, child.name),
      child.isDir,
    );
    await copyEntryTree(src, dest, child, childDest, overwrite);
  }
}

/**
 * Cross-origin transfer: GET/PROPFIND on `srcClient`, MKCOL/PUT on `destClient`.
 * `mode: 'move'` = copy then DELETE on source (only after copy succeeds).
 */
export async function transferEntryCrossServer(
  ctx: CrossServerTransferCtx,
  entry: TransferItem & { mime?: string | null },
  destFolder: string,
  mode: TransferMode,
): Promise<TransferOutcome> {
  const folder = destFolder.endsWith('/') ? destFolder : `${destFolder}/`;
  let destPath = ensureDirPath(joinPath(folder, pathBasename(entry.path) || entry.name), entry.isDir);
  try {
    let overwrite = false;
    if (await ctx.destClient.exists(destPath)) {
      const resolved = await resolveDestConflict(
        ctx.destClient,
        entry,
        destPath,
        folder,
        ctx.pickAction,
      );
      if (!resolved) return { entry, result: 'skipped' };
      destPath = resolved.destPath;
      overwrite = resolved.overwrite;
    }
    await copyEntryTree(ctx.srcClient, ctx.destClient, entry, destPath, overwrite);
    if (mode === 'move' || ctx.deleteSource) {
      await ctx.srcClient.delete(opPath(entry));
    }
    return { entry, result: 'done' };
  } catch (e) {
    return { entry, result: 'error', error: e instanceof Error ? e.message : String(e) };
  }
}

export async function runCrossServerTransferPlan(
  ctx: CrossServerTransferCtx,
  entries: Array<TransferItem & { mime?: string | null }>,
  destFolder: string,
  mode: TransferMode,
): Promise<TransferOutcome[]> {
  const results: TransferOutcome[] = [];
  for (const entry of entries) {
    results.push(await transferEntryCrossServer(ctx, entry, destFolder, mode));
  }
  return results;
}

/** Convenience when pasting `DavResource`s that already carry mime. */
export function asTransferItems(items: DavResource[]): Array<TransferItem & { mime?: string | null }> {
  return items.map((i) => ({
    path: i.isDir && !i.path.endsWith('/') ? `${i.path}/` : i.path,
    name: i.name,
    isDir: i.isDir,
    mime: i.mime,
  }));
}
