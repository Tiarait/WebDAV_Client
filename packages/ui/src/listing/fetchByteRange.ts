/**
 * Arbitrary byte Range into memory (media probes / listing thumbs).
 * Prefer {@link fetchDavByteRange} so desktop native HTTP / web proxy are used
 * (browser `fetch` to a remote DAV host is CORS-blocked).
 */

import type { DavClient } from '@webdav-client/core';

async function readBodyCapped(
  resp: Response,
  want: number,
): Promise<Uint8Array> {
  const reader = resp.body?.getReader();
  if (!reader) {
    const buf = new Uint8Array(await resp.arrayBuffer());
    return buf.byteLength > want ? buf.subarray(0, want) : buf;
  }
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

function assertRangeOk(resp: Response): void {
  if (resp.status === 206 || resp.status === 200) return;
  try {
    void resp.body?.cancel();
  } catch {
    /* ignore */
  }
  throw new Error(`HTTP ${resp.status}`);
}

/** Raw `fetch` Range — only when you already have a same-origin / CORS-ok URL. */
export async function fetchByteRange(
  url: string,
  headers: Record<string, string>,
  start: number,
  endInclusive: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const want = endInclusive - start + 1;
  const resp = await fetch(url, {
    method: 'GET',
    headers: { ...headers, Range: `bytes=${start}-${endInclusive}` },
    cache: 'no-store',
    signal,
  });
  assertRangeOk(resp);
  return readBodyCapped(resp, want);
}

/**
 * Range GET through DavClient transport (Tauri native HTTP / web proxy).
 * Prefer this for thumbs and media probes — avoids browser CORS on LAN DAV.
 */
export async function fetchDavByteRange(
  client: DavClient,
  path: string,
  start: number,
  endInclusive: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const want = endInclusive - start + 1;
  const resp = await client.request('GET', path, {
    signal,
    cache: 'no-store',
    headers: {
      Range: `bytes=${start}-${endInclusive}`,
      'Cache-Control': 'no-cache',
    },
  });
  assertRangeOk(resp);
  return readBodyCapped(resp, want);
}
