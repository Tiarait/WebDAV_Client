import { DavError, joinPath, type DavClient } from '@webdav-client/core';
import { errorMessage } from '../format.js';
import { putFileWithXhrProgress } from './putWithProgress.js';

export type UploadStatus = 'wait' | 'uploading' | 'done' | 'failed' | 'canceled';

export interface UploadRow {
  id: string;
  name: string;
  /** Sub-folder shown under the name for folder uploads (empty for flat files). */
  subPath: string;
  status: UploadStatus;
  progress: number;
  error?: string;
  /** Total bytes when known (for dock meta). */
  size?: number;
  /** Epoch ms when this row entered `uploading`. */
  startedAt?: number;
  /** DAV folder to open when the user clicks a successful row. */
  destFolder?: string;
  /** Server that received the upload (null = primary/active at enqueue time). */
  destServerId?: string | null;
}

export interface UploadEntry {
  id: string;
  /** Browser File when present (HTML5 drop / `<input type=file>`). */
  file?: File;
  /** Absolute local path on desktop (native OS drop). */
  localPath?: string;
  name: string;
  destPath: string;
  /** Folder segments from relative path, excluding the file name. */
  dirParts: string[];
  size: number;
}

/** Desktop large-file path: chunked temp + native PUT (optional). */
export type NativeUploadFn = (options: {
  file: File;
  url: string;
  headers: Record<string, string>;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}) => Promise<void>;

export type NativePathUploadFn = (options: {
  path: string;
  url: string;
  headers: Record<string, string>;
  contentType?: string;
  signal?: AbortSignal;
  onProgress?: (pct: number) => void;
}) => Promise<void>;

/** Above this size on desktop, prefer native streaming upload for browser Files. */
export const NATIVE_UPLOAD_THRESHOLD = 8 * 1024 * 1024;

let seq = 0;
function nextId(): string {
  seq += 1;
  return `up-${Date.now()}-${seq}`;
}

/**
 * `webkitRelativePath` comes from `<input webkitdirectory>` picks; `_wdRelPath`
 * comes from OS folder drops (`upload/osFileDrop.ts`) — see there for why.
 */
function relPathOf(file: File): string {
  const f = file as File & { webkitRelativePath?: string; _wdRelPath?: string };
  return f.webkitRelativePath || f._wdRelPath || file.name;
}

/** Destination DAV path = destFolder + (webkitRelativePath || name). */
export function resolveDestPath(destFolder: string, file: File): string {
  return joinPath(destFolder, relPathOf(file));
}

/** Sub-folder portion of a (possibly folder-uploaded) file's relative path. */
export function subPathOf(file: File): string {
  const rel = relPathOf(file);
  const slash = rel.lastIndexOf('/');
  return slash > 0 ? rel.slice(0, slash) : '';
}

function dirPartsOfRel(rel: string): string[] {
  const parts = rel.split('/').filter(Boolean);
  parts.pop();
  return parts;
}

function dirPartsOf(file: File): string[] {
  return dirPartsOfRel(relPathOf(file));
}

export function buildEntries(files: File[], destFolder: string): UploadEntry[] {
  return files.map((file) => ({
    id: nextId(),
    file,
    name: file.name,
    destPath: resolveDestPath(destFolder, file),
    dirParts: dirPartsOf(file),
    size: file.size,
  }));
}

/** Desktop native OS-drop paths → upload entries (preserves folder relative paths). */
export function buildPathEntries(
  items: { path: string; name: string; relativePath: string; size: number }[],
  destFolder: string,
): UploadEntry[] {
  return items.map((item) => ({
    id: nextId(),
    localPath: item.path,
    name: item.name,
    destPath: joinPath(destFolder, item.relativePath || item.name),
    dirParts: dirPartsOfRel(item.relativePath || item.name),
    size: item.size,
  }));
}

/** MKCOL treats "already exists" as 405/409 on most servers — not a real failure. */
function isExistsError(e: unknown): boolean {
  return e instanceof DavError && (e.status === 405 || e.status === 409);
}

/**
 * Creates the folder chain a `webkitdirectory` upload needs below `destFolder`,
 * skipping dirs already made this run. No-op for flat file uploads (empty `dirParts`) —
 * `destFolder` itself is the current listing and is assumed to already exist.
 */
async function ensureParentDirs(
  client: DavClient,
  destFolder: string,
  dirParts: string[],
  created: Set<string>,
  signal: AbortSignal,
): Promise<void> {
  let dir = destFolder.replace(/\/+$/, '');
  for (const part of dirParts) {
    dir = `${dir}/${part}`;
    if (created.has(dir)) continue;
    created.add(dir);
    try {
      await client.mkcol(dir, signal);
    } catch (e) {
      if (!isExistsError(e)) throw e;
    }
  }
}

export interface UploadPoolCtx {
  client: DavClient;
  destFolder: string;
  /** Reactive row list — mutated in place so Vue picks up progress/status changes. */
  rows: UploadRow[];
  controllers: Map<string, AbortController>;
  isCanceled: () => boolean;
  concurrency?: number;
  /** Desktop: stream large browser Files via chunked PUT. */
  nativeUpload?: NativeUploadFn;
  /** Desktop: PUT from filesystem path (OS drag-drop). */
  nativePathUpload?: NativePathUploadFn;
  /** Prefer native upload when `file.size >=` this (default 8 MiB). */
  nativeThreshold?: number;
  /**
   * Rewrite absolute PUT URL/headers for browser proxy (webdav-fs / api-dav).
   * When set, browser File uploads use XHR + upload progress instead of fetch.
   */
  adaptBrowserPut?: (
    absoluteUrl: string,
    headers: Record<string, string>,
  ) => { url: string; headers: Record<string, string> };
}

function guessContentType(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.txt') || lower.endsWith('.md')) return 'text/plain';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html';
  if (lower.endsWith('.zip')) return 'application/zip';
  return 'application/octet-stream';
}

/** Runs a concurrency-limited upload pool against `rows`, returning how many succeeded. */
export async function runUploadPool(
  entries: UploadEntry[],
  ctx: UploadPoolCtx,
): Promise<{ succeeded: number }> {
  const createdDirs = new Set<string>();
  let cursor = 0;
  let succeeded = 0;
  const poolSize = Math.max(1, Math.min(ctx.concurrency ?? 3, entries.length));
  const threshold = ctx.nativeThreshold ?? NATIVE_UPLOAD_THRESHOLD;

  async function worker(): Promise<void> {
    for (;;) {
      if (ctx.isCanceled()) return;
      const idx = cursor;
      cursor += 1;
      if (idx >= entries.length) return;
      const entry = entries[idx]!;
      const row = ctx.rows.find((r) => r.id === entry.id);
      if (!row || row.status !== 'wait') continue;
      if (ctx.isCanceled()) {
        row.status = 'canceled';
        continue;
      }
      const controller = new AbortController();
      ctx.controllers.set(entry.id, controller);
      row.status = 'uploading';
      row.progress = 0;
      row.startedAt = Date.now();
      row.error = undefined;
      try {
        await ensureParentDirs(
          ctx.client,
          ctx.destFolder,
          entry.dirParts,
          createdDirs,
          controller.signal,
        );

        if (entry.localPath && ctx.nativePathUpload) {
          const contentType = guessContentType(entry.name);
          const prepared = ctx.client.preparePut(entry.destPath, { contentType });
          await ctx.nativePathUpload({
            path: entry.localPath,
            url: prepared.url,
            headers: prepared.headers,
            contentType,
            signal: controller.signal,
            onProgress(pct) {
              row.progress = Math.max(0, Math.min(99, pct));
            },
          });
          row.progress = 100;
        } else if (entry.file) {
          const contentType = entry.file.type || guessContentType(entry.file.name);
          const useNative = !!ctx.nativeUpload && entry.file.size >= threshold;
          if (useNative) {
            const prepared = ctx.client.preparePut(entry.destPath, { contentType });
            await ctx.nativeUpload!({
              file: entry.file,
              url: prepared.url,
              headers: prepared.headers,
              signal: controller.signal,
              onProgress(pct) {
                row.progress = Math.max(0, Math.min(99, pct));
              },
            });
          } else {
            const prepared = ctx.client.preparePut(entry.destPath, { contentType });
            const adapted = ctx.adaptBrowserPut
              ? ctx.adaptBrowserPut(prepared.url, prepared.headers)
              : prepared;
            // Prefer XHR only through same-origin proxy (upload.onprogress).
            // Direct remote XHR needs CORS; use DavClient transport instead.
            if (ctx.adaptBrowserPut && typeof XMLHttpRequest !== 'undefined') {
              await putFileWithXhrProgress({
                url: adapted.url,
                headers: adapted.headers,
                body: entry.file,
                signal: controller.signal,
                onProgress(pct) {
                  row.progress = Math.max(0, Math.min(99, pct));
                },
              });
            } else {
              await ctx.client.put(entry.destPath, entry.file, {
                contentType,
                signal: controller.signal,
              });
            }
          }
          row.progress = 100;
        } else {
          throw new Error('Upload entry has no file or path');
        }
        row.status = 'done';
        succeeded += 1;
      } catch (e) {
        if (controller.signal.aborted) {
          row.status = 'canceled';
        } else {
          row.status = 'failed';
          row.error = errorMessage(e);
          row.progress = 100;
        }
      } finally {
        ctx.controllers.delete(entry.id);
      }
    }
  }

  await Promise.all(Array.from({ length: poolSize }, worker));
  // Only cancel wait rows from this batch (don't wipe a concurrent enqueue/retry).
  const batchIds = new Set(entries.map((e) => e.id));
  for (const row of ctx.rows) {
    if (batchIds.has(row.id) && row.status === 'wait') row.status = 'canceled';
  }
  return { succeeded };
}
