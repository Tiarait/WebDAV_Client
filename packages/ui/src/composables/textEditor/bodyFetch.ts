import {
  elementsByLocalName,
  parseEtag,
  type DavClient,
  type DavResource,
} from '@webdav-client/core';
import { formatBytes } from '../../format.js';
import { t } from '../../i18n/index.js';
import {
  decodeTextBuffer,
  looksBinary,
} from '../../editor/textLimits.js';
import { getRuntimeLimits } from '../../limits/runtimeLimits.js';

export function contentLengthHint(res: Response, item: DavResource): number | null {
  const h = res.headers.get('Content-Length') || res.headers.get('content-length');
  if (h) {
    const n = Number(h);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  if (item.size != null && item.size >= 0) return item.size;
  return null;
}

export function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

/** Read response body with a hard byte cap (cancels the stream past the limit). */
export async function readBodyCapped(
  res: Response,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const hinted = Number(res.headers.get('content-length')) || 0;
  if (hinted > maxBytes) {
    try {
      await res.body?.cancel();
    } catch {
      /* ignore */
    }
    throw new Error(t('File too large to edit (%s)', formatBytes(hinted)));
  }
  const reader = res.body?.getReader();
  if (!reader) {
    const buf = await res.arrayBuffer();
    if (buf.byteLength > maxBytes) {
      throw new Error(t('File too large to edit (%s)', formatBytes(buf.byteLength)));
    }
    return buf;
  }
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    if (signal?.aborted) {
      try {
        await reader.cancel();
      } catch {
        /* ignore */
      }
      throw new DOMException('Aborted', 'AbortError');
    }
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      received += value.byteLength;
      if (received > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          /* ignore */
        }
        throw new Error(t('File too large to edit (%s)', formatBytes(received)));
      }
      chunks.push(value);
    }
  }
  const out = new Uint8Array(received);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out.buffer;
}

export async function fetchEtagAfterPut(
  client: DavClient,
  path: string,
  fallback: string | null,
): Promise<string | null> {
  try {
    const xml = await client.propfindMeta(path);
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const node = elementsByLocalName(doc, 'response')[0];
    if (node) {
      const etag = parseEtag(node);
      if (etag) return etag;
    }
  } catch {
    /* keep fallback */
  }
  try {
    const meta = await client.stat(path);
    if (meta?.etag) return meta.etag;
  } catch {
    /* keep fallback */
  }
  return fallback;
}

export async function fetchRemoteText(
  client: DavClient,
  item: DavResource,
  signal?: AbortSignal,
): Promise<{
  text: string;
  etag: string | null;
  hadBom: boolean;
} | null> {
  const hard = getRuntimeLimits().editorHardBytes;
  if (item.size != null && item.size > hard) {
    throw new Error(t('File too large to edit (%s)', formatBytes(item.size)));
  }
  const res = await client.get(item.path, signal);
  const etag =
    res.headers.get('ETag') || res.headers.get('etag') || item.etag;
  const hinted = contentLengthHint(res, item);
  if (hinted != null && hinted > hard) {
    try {
      await res.body?.cancel();
    } catch {
      /* ignore */
    }
    throw new Error(t('File too large to edit (%s)', formatBytes(hinted)));
  }
  const buf = await readBodyCapped(res, hard, signal);
  if (looksBinary(buf)) {
    throw new Error(t('This file looks binary and cannot be edited as text'));
  }
  const decoded = decodeTextBuffer(buf);
  return { text: decoded.text, etag, hadBom: decoded.hadBom };
}
