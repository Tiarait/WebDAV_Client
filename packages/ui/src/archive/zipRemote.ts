import {
  BlobWriter,
  configure,
  HttpRangeReader,
  ZipReader,
  type Entry,
  type FileEntry,
} from '@zip.js/zip.js';
import { t } from '../i18n/index.js';
import { formatBytes } from '@webdav-client/core';
import {
  ArchiveFetchError,
  getMaxPreviewBlobBytes,
  probeRangeSupport,
} from './rangeFetch.js';
import type { FetchLike } from './davFetch.js';
import type { ZipEntry } from './zipList.js';

configure({ useWebWorkers: false });

const MAX_ZIP_ENTRIES = 10_000;

export interface RemoteZipSession {
  url: string;
  headers: Record<string, string>;
  size: number;
  entries: ZipEntry[];
  /** zip.js file entries by inner path (no trailing slash). */
  byPath: Map<string, FileEntry>;
  close: () => Promise<void>;
}

export type OpenRemoteZipOpts = {
  signal?: AbortSignal;
  /** DavClient transport — required on desktop (browser fetch is CORS-blocked). */
  fetch?: FetchLike;
};

function isPasswordError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err || '').toLowerCase();
  return msg.includes('password') || msg.includes('encrypted') || msg.includes('decrypt');
}

function isCorruptError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err || '').toLowerCase();
  return (
    msg.includes('invalid') ||
    msg.includes('corrupt') ||
    msg.includes('unexpected') ||
    msg.includes('end of')
  );
}

/**
 * List ZIP entries via HTTP Range (central directory only) — no full download.
 * Keeps a ZipReader session so individual entries can be extracted on demand.
 */
export async function openRemoteZip(
  url: string,
  headers: Record<string, string>,
  signalOrOpts?: AbortSignal | OpenRemoteZipOpts,
): Promise<RemoteZipSession> {
  const opts: OpenRemoteZipOpts =
    signalOrOpts instanceof AbortSignal || signalOrOpts == null
      ? { signal: signalOrOpts ?? undefined }
      : signalOrOpts;
  const meta = await probeRangeSupport(url, headers, opts);
  if (!meta.supportsRange) {
    throw new ArchiveFetchError(
      'no_range',
      t(
        'Server does not support partial download (HTTP Range). Archive preview was cancelled to avoid downloading the entire file.',
      ),
    );
  }

  let reader: ZipReader<Entry> | null = null;
  try {
    reader = new ZipReader(
      new HttpRangeReader(url, {
        headers: Object.entries(headers),
        ...(opts.fetch ? { fetch: opts.fetch } : {}),
      }),
    );
    const zipEntries = await reader.getEntries();
    if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    const mapped: ZipEntry[] = [];
    const byPath = new Map<string, FileEntry>();
    let encrypted = false;

    for (const entry of zipEntries) {
      if (mapped.length >= MAX_ZIP_ENTRIES) break;
      const name = entry.filename || '';
      if (!name) continue;
      if (entry.encrypted) encrypted = true;
      const isDir = !!entry.directory || name.endsWith('/');
      const path = name.replace(/\/+$/, '');
      mapped.push({
        path,
        name,
        isDir,
        size: isDir ? 0 : Number(entry.uncompressedSize ?? 0),
        compressedSize: isDir ? undefined : Number(entry.compressedSize ?? 0),
        compressionMethod: isDir
          ? undefined
          : Number(entry.compressionMethod ?? 0),
      });
      if (!isDir && !entry.directory) {
        byPath.set(path, entry as FileEntry);
      }
    }

    if (encrypted) {
      await reader.close().catch(() => {});
      throw new ArchiveFetchError(
        'password_required',
        t('This archive is password-protected.'),
      );
    }

    const sessionReader = reader;
    reader = null;
    return {
      url,
      headers,
      size: meta.size,
      entries: mapped,
      byPath,
      async close() {
        try {
          await sessionReader.close();
        } catch {
          /* ignore */
        }
      },
    };
  } catch (err) {
    try {
      await reader?.close();
    } catch {
      /* ignore */
    }
    if (err instanceof ArchiveFetchError) throw err;
    if (isPasswordError(err)) {
      throw new ArchiveFetchError(
        'password_required',
        t('This archive is password-protected.'),
        err,
      );
    }
    if (isCorruptError(err)) {
      throw new ArchiveFetchError(
        'corrupt',
        t('Archive is damaged or not a valid ZIP file.'),
        err,
      );
    }
    throw err;
  }
}

export async function extractRemoteZipEntry(
  session: RemoteZipSession,
  innerPath: string,
): Promise<Blob> {
  const entry = session.byPath.get(innerPath);
  if (!entry) throw new Error(t('File not found in archive.'));
  const listed = session.entries.find((e) => e.path === innerPath);
  const size = listed?.size ?? Number(entry.uncompressedSize ?? 0);
  if (size > getMaxPreviewBlobBytes()) {
    throw new ArchiveFetchError(
      'too_large',
      t(
        'File is too large to extract in the browser (%s).',
        formatBytes(size),
      ),
    );
  }
  return entry.getData(new BlobWriter());
}
