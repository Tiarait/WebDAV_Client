import { formatBytes } from '@webdav-client/core';
import { t } from '../i18n/index.js';
import { getRuntimeLimits } from '../limits/runtimeLimits.js';
import type { FetchLike } from './davFetch.js';

/** Soft cap for full-archive download (tar.gz / no-Range fallback). */
export function getMaxFullArchiveBytes(): number {
  return getRuntimeLimits().archiveFullBytes;
}

/** Hard cap for blob-based preview / extract — prefer stream URLs when possible. */
export function getMaxPreviewBlobBytes(): number {
  return getRuntimeLimits().previewBlobBytes;
}

/** @deprecated use getMaxFullArchiveBytes() */
export const MAX_FULL_ARCHIVE_BYTES = 256 * 1024 * 1024;
/** @deprecated use getMaxPreviewBlobBytes() */
export const MAX_PREVIEW_BLOB_BYTES = 256 * 1024 * 1024;

export type ArchiveFetchOpts = {
  signal?: AbortSignal;
  /** Prefer DavClient transport (desktop / proxy) over browser `fetch`. */
  fetch?: FetchLike;
};

function doFetch(
  url: string,
  init: RequestInit,
  fetchImpl?: FetchLike,
): Promise<Response> {
  return (fetchImpl ?? fetch)(url, init);
}

/** Fetch a single Range [0, endInclusive] into memory (properties / probes). */
export async function fetchRangeBytes(
  url: string,
  headers: Record<string, string>,
  endInclusive: number,
  signalOrOpts?: AbortSignal | ArchiveFetchOpts,
): Promise<Uint8Array> {
  const opts: ArchiveFetchOpts =
    signalOrOpts instanceof AbortSignal || signalOrOpts == null
      ? { signal: signalOrOpts ?? undefined }
      : signalOrOpts;
  const resp = await doFetch(
    url,
    {
      method: 'GET',
      headers: { ...headers, Range: `bytes=0-${endInclusive}` },
      cache: 'no-store',
      signal: opts.signal,
    },
    opts.fetch,
  );
  if (resp.status !== 206 && resp.status !== 200) {
    try {
      await resp.body?.cancel();
    } catch {
      /* ignore */
    }
    throw new ArchiveFetchError('http', `HTTP ${resp.status}`);
  }
  const want = endInclusive + 1;
  const reader = resp.body?.getReader();
  if (!reader) {
    const buf = new Uint8Array(await resp.arrayBuffer());
    return buf.byteLength > want ? buf.subarray(0, want) : buf;
  }
  // Read only what we need, then cancel — servers that ignore Range (200) or
  // leave a 206 body open would otherwise hang `arrayBuffer()` / keep the sheet busy.
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    while (received < want) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      received += value.byteLength;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      /* ignore */
    }
  }
  const out = new Uint8Array(Math.min(received, want));
  let offset = 0;
  for (const c of chunks) {
    if (offset >= out.byteLength) break;
    const n = Math.min(c.byteLength, out.byteLength - offset);
    out.set(c.subarray(0, n), offset);
    offset += n;
  }
  return out;
}

export class ArchiveFetchError extends Error {
  readonly code: string;
  constructor(code: string, message: string, cause?: unknown) {
    super(message);
    this.name = 'ArchiveFetchError';
    this.code = code;
    if (cause !== undefined) (this as Error & { cause?: unknown }).cause = cause;
  }
}

export function archiveErrorMessage(err: unknown): string {
  if (err instanceof ArchiveFetchError) {
    switch (err.code) {
      case 'no_range':
        return t(
          'Server does not support partial download (HTTP Range). Archive preview was cancelled to avoid downloading the entire file.',
        );
      case 'too_large':
        return err.message;
      case 'password_required':
        return t('This archive is password-protected.');
      case 'corrupt':
        return t('Archive is damaged or not a valid ZIP file.');
      case 'unsupported':
        return t(
          'This archive format cannot be browsed in the app. Download the file to open it.',
        );
      default:
        return err.message || t('Failed to read archive.');
    }
  }
  const msg = err instanceof Error ? err.message : String(err || '');
  // WebKit/Safari CORS noise when archive Range used browser fetch on LAN DAV.
  if (/load failed|failed to fetch|networkerror|network request failed/i.test(msg)) {
    return t('Failed to read archive.');
  }
  return msg || t('Failed to read archive.');
}

export async function probeRangeSupport(
  url: string,
  headers: Record<string, string>,
  signalOrOpts?: AbortSignal | ArchiveFetchOpts,
): Promise<{ size: number; supportsRange: boolean }> {
  const opts: ArchiveFetchOpts =
    signalOrOpts instanceof AbortSignal || signalOrOpts == null
      ? { signal: signalOrOpts ?? undefined }
      : signalOrOpts;
  const resp = await doFetch(
    url,
    {
      method: 'GET',
      headers: { ...headers, Range: 'bytes=0-0' },
      cache: 'no-store',
      signal: opts.signal,
    },
    opts.fetch,
  );
  if (resp.status === 206) {
    const cr = resp.headers.get('Content-Range') || '';
    const m = /\/(\d+)\s*$/.exec(cr);
    const size = m ? parseInt(m[1]!, 10) : NaN;
    try {
      await resp.body?.cancel();
    } catch {
      /* ignore */
    }
    if (!Number.isFinite(size) || size <= 0) {
      throw new ArchiveFetchError('no_size', t('Failed to read archive.'));
    }
    return { size, supportsRange: true };
  }
  if (resp.status === 200) {
    const cl = parseInt(resp.headers.get('Content-Length') || '', 10);
    try {
      await resp.body?.cancel();
    } catch {
      /* ignore */
    }
    return {
      size: Number.isFinite(cl) && cl > 0 ? cl : 0,
      supportsRange: false,
    };
  }
  try {
    await resp.body?.cancel();
  } catch {
    /* ignore */
  }
  throw new ArchiveFetchError('http', `HTTP ${resp.status}`);
}

export async function fetchFullCapped(
  url: string,
  headers: Record<string, string>,
  maxBytes: number,
  knownSize?: number | null,
  signalOrOpts?: AbortSignal | ArchiveFetchOpts,
): Promise<Uint8Array> {
  const opts: ArchiveFetchOpts =
    signalOrOpts instanceof AbortSignal || signalOrOpts == null
      ? { signal: signalOrOpts ?? undefined }
      : signalOrOpts;
  if (knownSize != null && knownSize > maxBytes) {
    throw new ArchiveFetchError(
      'too_large',
      t(
        'Archive is %s. Preview requires downloading the file (limit %s).',
        formatBytes(knownSize),
        formatBytes(maxBytes),
      ),
    );
  }
  const resp = await doFetch(
    url,
    {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: opts.signal,
    },
    opts.fetch,
  );
  if (!resp.ok) throw new ArchiveFetchError('http', `HTTP ${resp.status}`);
  const reader = resp.body?.getReader();
  if (!reader) {
    const buf = new Uint8Array(await resp.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new ArchiveFetchError(
        'too_large',
        t('Archive exceeds preview size limit (%s).', formatBytes(maxBytes)),
      );
    }
    return buf;
  }
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        /* ignore */
      }
      throw new ArchiveFetchError(
        'too_large',
        t('Archive exceeds preview size limit (%s).', formatBytes(maxBytes)),
      );
    }
    chunks.push(value);
  }
  const out = new Uint8Array(received);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}
