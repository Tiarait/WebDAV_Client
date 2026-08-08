import {
  formatBytes,
  joinPath,
  pathBasename,
  type DavClient,
  type DavResource,
} from '@webdav-client/core';
import { t } from '../i18n/index.js';
import type { AskAction } from '../composables/useDialogs.js';
import { getRuntimeLimits } from '../limits/runtimeLimits.js';
import {
  nextFreePath,
  type TransferItem,
  type TransferMode,
  type TransferOutcome,
} from './conflictTransfer.js';
import { bufferResponseToOpfsFile, canUseOpfsTransfer } from './opfsTransfer.js';
import { ensureDirPath, opPath } from './paths.js';
import { putFileWithXhrProgress } from './putWithProgress.js';

/**
 * Soft confirm for long cross-server copies (time, not RAM) when streaming / OPFS.
 * Blob fallback still hard-caps below.
 * @deprecated Prefer getRuntimeLimits().crossServerSoftBytes
 */
export function getCrossServerSoftBytes(): number {
  return getRuntimeLimits().crossServerSoftBytes;
}

/** Only when we must buffer the whole file in JS (no request streams / OPFS). */
export function getCrossServerBlobHardBytes(): number {
  return getRuntimeLimits().crossServerBlobBytes;
}

/** @deprecated use getCrossServerSoftBytes() */
export const CROSS_SERVER_SOFT_BYTES = 256 * 1024 * 1024;
/** @deprecated use getCrossServerBlobHardBytes() */
export const CROSS_SERVER_BLOB_HARD_BYTES = 1024 * 1024 * 1024;

export interface CrossServerTransferCtx {
  srcClient: DavClient;
  destClient: DavClient;
  pickAction: AskAction;
  /** After successful copy on cross-server "move". */
  deleteSource?: boolean;
  signal?: AbortSignal;
  confirmLarge?: (message: string) => Promise<boolean>;
  /** 0–100 best-effort progress while streaming / buffering. */
  onProgress?: (pct: number) => void;
  /** Rewrite PUT URL/headers for same-origin proxy (web / cli-hosted). */
  adaptBrowserPut?: (
    url: string,
    headers: Record<string, string>,
  ) => { url: string; headers: Record<string, string> };
}

/**
 * Chromium can stream a ReadableStream as a fetch request body (`duplex: half`).
 * Normal uploads use XHR + Blob/File and never need this.
 */
export function canStreamRequestBody(): boolean {
  if (typeof ReadableStream === 'undefined' || typeof Request === 'undefined') {
    return false;
  }
  try {
    // Feature-detect: constructing a Request with a stream body + duplex.
    // eslint-disable-next-line no-new
    new Request('https://example.invalid', {
      method: 'POST',
      body: new ReadableStream(),
      duplex: 'half',
    } as RequestInit);
    return true;
  } catch {
    return false;
  }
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

function isAbortError(e: unknown): boolean {
  return (
    (e instanceof DOMException && e.name === 'AbortError') ||
    (e instanceof Error && e.name === 'AbortError')
  );
}

function tooLargeError(size: number): Error {
  return new Error(
    t(
      'File is too large to copy between servers in the browser (%s).',
      formatBytes(size),
    ),
  );
}

/** Map a 0–100 phase into an overall range (inclusive ends). */
function mapPct(phase: number, from: number, to: number): number {
  const p = Math.max(0, Math.min(100, phase));
  return Math.round(from + ((to - from) * p) / 100);
}

/**
 * Count bytes as they flow GET→PUT so duplex streaming reports live progress.
 * Fetch itself has no upload progress for ReadableStream bodies.
 */
function tapByteProgress(
  body: ReadableStream<Uint8Array>,
  opts: {
    total: number;
    onBytes: (received: number) => void;
    signal?: AbortSignal;
  },
): ReadableStream<Uint8Array> {
  let received = 0;
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        if (opts.signal?.aborted) {
          controller.error(new DOMException('Aborted', 'AbortError'));
          return;
        }
        received += chunk.byteLength;
        opts.onBytes(received);
        controller.enqueue(chunk);
      },
    }),
  );
}

async function putBlobWithProgress(
  dest: DavClient,
  destPath: string,
  body: Blob,
  putOpts: {
    overwrite: boolean;
    contentType?: string;
    signal?: AbortSignal;
  },
  onProgress: ((pct: number) => void) | undefined,
  adaptBrowserPut: CrossServerTransferCtx['adaptBrowserPut'],
  hardCap: number,
): Promise<void> {
  if (body.size > hardCap) throw tooLargeError(body.size);
  const prepared = dest.preparePut(destPath, {
    overwrite: putOpts.overwrite,
    contentType: putOpts.contentType,
    contentLength: body.size,
  });
  const adapted = adaptBrowserPut
    ? adaptBrowserPut(prepared.url, prepared.headers)
    : prepared;
  if (typeof XMLHttpRequest !== 'undefined') {
    await putFileWithXhrProgress({
      url: adapted.url,
      headers: adapted.headers,
      body,
      signal: putOpts.signal,
      onProgress,
    });
    return;
  }
  await dest.put(destPath, body, {
    overwrite: putOpts.overwrite,
    contentType: putOpts.contentType,
    signal: putOpts.signal,
    contentLength: body.size,
  });
  onProgress?.(100);
}

/**
 * Cross-server only: pipe GET response body into one PUT (low memory).
 * Safari / no duplex: OPFS disk bridge → PUT(File). Last resort: capped Blob.
 *
 * Large files used to freeze the dock ~25–35%: fetch has no upload progress for
 * duplex stream bodies, and the OPFS/blob fallbacks only stepped at phase boundaries.
 */
async function copyFile(
  ctx: CrossServerTransferCtx,
  srcPath: string,
  destPath: string,
  overwrite: boolean,
  mime: string | null,
  knownSize: number | null,
): Promise<void> {
  const { srcClient: src, destClient: dest, signal, confirmLarge, onProgress } = ctx;
  const report = (pct: number) => onProgress?.(Math.max(0, Math.min(100, pct)));
  const streamOk = canStreamRequestBody();
  const opfsOk = canUseOpfsTransfer();
  const soft = getCrossServerSoftBytes();
  const hard = getCrossServerBlobHardBytes();
  const large = knownSize != null && knownSize > soft;

  if (large && confirmLarge) {
    const ok = await confirmLarge(
      streamOk
        ? t(
            'This file is large (%s). Copying between servers may take a while. Continue?',
            formatBytes(knownSize),
          )
        : opfsOk
          ? t(
              'This file is large (%s). Copying between servers will use a temporary disk buffer. Continue?',
              formatBytes(knownSize),
            )
          : t(
              'This file is large (%s). Copying between servers may use a lot of memory. Continue?',
              formatBytes(knownSize),
            ),
    );
    if (!ok) throw new DOMException('Aborted', 'AbortError');
  }

  // Without streaming or OPFS, refuse before GET when size is known over blob cap.
  if (!streamOk && !opfsOk && knownSize != null && knownSize > hard) {
    throw tooLargeError(knownSize);
  }

  report(4);
  const res = await src.get(srcPath, signal);
  report(8);
  const cl = Number(res.headers.get('content-length')) || 0;
  const sizeHint = cl > 0 ? cl : knownSize;

  if (!streamOk && !opfsOk && sizeHint != null && sizeHint > hard) {
    try {
      await res.body?.cancel();
    } catch {
      /* ignore */
    }
    throw tooLargeError(sizeHint);
  }

  const contentType = mime || res.headers.get('content-type') || undefined;
  const putOpts = {
    overwrite,
    contentType,
    signal,
  };
  const fileName = pathBasename(srcPath) || 'file';
  const total = sizeHint != null && sizeHint > 0 ? sizeHint : 0;

  /** Buffer to OPFS (download progress 8–55) then XHR PUT (55–99). */
  async function viaOpfs(response: Response): Promise<void> {
    if (!response.body) throw new Error('Response has no body');
    const { file, cleanup } = await bufferResponseToOpfsFile(response, fileName, {
      signal,
      knownSize: total || null,
      onProgress: (p) => report(mapPct(p, 8, 55)),
    });
    try {
      await putBlobWithProgress(
        dest,
        destPath,
        file,
        putOpts,
        (p) => report(mapPct(p, 55, 99)),
        ctx.adaptBrowserPut,
        hard,
      );
      report(100);
    } finally {
      await cleanup();
    }
  }

  // Duplex GET→PUT with byte tap (fastest when supported). Progress used to freeze
  // here because fetch has no upload events for ReadableStream bodies.
  if (streamOk && res.body) {
    try {
      const tapped = tapByteProgress(res.body, {
        total,
        signal,
        onBytes: (received) => {
          if (total > 0) report(mapPct(Math.round((received / total) * 100), 8, 95));
          else report(Math.min(90, 8 + Math.floor(received / (512 * 1024))));
        },
      });
      await dest.put(destPath, tapped, {
        ...putOpts,
        contentLength: total > 0 ? total : undefined,
      });
      report(100);
      return;
    } catch (e) {
      if (isAbortError(e) || signal?.aborted) throw e;
      // Body may be consumed — one retry via OPFS/blob with live progress.
      report(10);
      const retry = await src.get(srcPath, signal);
      if (opfsOk && retry.body) {
        await viaOpfs(retry);
        return;
      }
      const blob = await readBlobWithProgress(retry, total, hard, signal, (p) =>
        report(mapPct(p, 10, 55)),
      );
      await putBlobWithProgress(
        dest,
        destPath,
        blob,
        putOpts,
        (p) => report(mapPct(p, 55, 99)),
        ctx.adaptBrowserPut,
        hard,
      );
      report(100);
      return;
    }
  }

  if (opfsOk && res.body) {
    await viaOpfs(res);
    return;
  }

  const blob = await readBlobWithProgress(res, total, hard, signal, (p) =>
    report(mapPct(p, 8, 55)),
  );
  await putBlobWithProgress(
    dest,
    destPath,
    blob,
    putOpts,
    (p) => report(mapPct(p, 55, 99)),
    ctx.adaptBrowserPut,
    hard,
  );
  report(100);
}

async function readBlobWithProgress(
  res: Response,
  total: number,
  hardCap: number,
  signal: AbortSignal | undefined,
  onProgress: (pct: number) => void,
): Promise<Blob> {
  if (!res.body) {
    const blob = await res.blob();
    if (blob.size > hardCap) throw tooLargeError(blob.size);
    onProgress(100);
    return blob;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    if (signal?.aborted) {
      await reader.cancel().catch(() => undefined);
      throw new DOMException('Aborted', 'AbortError');
    }
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      received += value.byteLength;
      if (received > hardCap) {
        await reader.cancel().catch(() => undefined);
        throw tooLargeError(received);
      }
      if (total > 0) onProgress(Math.min(99, Math.round((received / total) * 100)));
      else onProgress(Math.min(95, Math.floor(received / (512 * 1024))));
    }
  }
  onProgress(100);
  return new Blob(chunks as BlobPart[]);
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
  ctx: CrossServerTransferCtx,
  entry: TransferItem & { mime?: string | null; size?: number | null },
  destPath: string,
  overwrite: boolean,
): Promise<void> {
  const srcPath = opPath(entry);
  if (!entry.isDir) {
    await copyFile(
      ctx,
      srcPath,
      destPath,
      overwrite,
      entry.mime ?? null,
      entry.size ?? null,
    );
    return;
  }
  await ensureDestDir(ctx.destClient, destPath, overwrite);
  const listing = await ctx.srcClient.list(srcPath, 1, ctx.signal);
  const children = listing.items.filter((i) => {
    const a = i.path.replace(/\/+$/, '');
    const b = srcPath.replace(/\/+$/, '');
    return a !== b;
  });
  for (const child of children) {
    if (ctx.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const childDest = ensureDirPath(
      joinPath(destPath, child.name),
      child.isDir,
    );
    await copyEntryTree(ctx, child, childDest, overwrite);
  }
}

/**
 * Cross-origin transfer: GET/PROPFIND on `srcClient`, MKCOL/PUT on `destClient`.
 * `mode: 'move'` = copy then DELETE on source (only after copy succeeds).
 */
export async function transferEntryCrossServer(
  ctx: CrossServerTransferCtx,
  entry: TransferItem & { mime?: string | null; size?: number | null },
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
    await copyEntryTree(ctx, entry, destPath, overwrite);
    if (mode === 'move' || ctx.deleteSource) {
      await ctx.srcClient.delete(opPath(entry), ctx.signal);
    }
    return { entry, result: 'done' };
  } catch (e) {
    if (isAbortError(e)) {
      return { entry, result: 'skipped' };
    }
    return { entry, result: 'error', error: e instanceof Error ? e.message : String(e) };
  }
}

export async function runCrossServerTransferPlan(
  ctx: CrossServerTransferCtx,
  entries: Array<TransferItem & { mime?: string | null; size?: number | null }>,
  destFolder: string,
  mode: TransferMode,
): Promise<TransferOutcome[]> {
  const results: TransferOutcome[] = [];
  for (const entry of entries) {
    if (ctx.signal?.aborted) break;
    results.push(await transferEntryCrossServer(ctx, entry, destFolder, mode));
  }
  return results;
}

/** Convenience when pasting `DavResource`s that already carry mime. */
export function asTransferItems(items: DavResource[]): Array<TransferItem & { mime?: string | null; size?: number | null }> {
  return items.map((i) => ({
    path: i.isDir && !i.path.endsWith('/') ? `${i.path}/` : i.path,
    name: i.name,
    isDir: i.isDir,
    mime: i.mime,
    size: i.size,
  }));
}

/** @deprecated use getCrossServerBlobHardBytes() */
export const CROSS_SERVER_HARD_BYTES = CROSS_SERVER_BLOB_HARD_BYTES;
