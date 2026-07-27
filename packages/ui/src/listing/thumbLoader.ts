import type { DavClient, DavResource } from '@webdav-client/core';
import { previewKind } from '../preview/types.js';

const MAX_FILE_BYTES = 12 * 1024 * 1024;
const MAX_SVG_BYTES = 512 * 1024;
/** Skip canvas re-encode when original is already listing-sized. */
const PASS_THROUGH_BYTES = 180 * 1024;
const MAX_EDGE = 360;
const CONCURRENCY = 2;
const LRU_MAX = 48;

type CacheEntry = { url: string; touch: number };

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<string | null>>();
let active = 0;
const waiters: Array<() => void> = [];

function cacheKey(item: DavResource): string {
  // v3: WebP thumbs (PNG fallback); v2 was PNG-only after JPEG alpha bug.
  return `v3|${item.path}|${item.etag || ''}|${item.size ?? ''}|${item.modified || ''}`;
}

function touch(key: string, url: string) {
  cache.delete(key);
  cache.set(key, { url, touch: Date.now() });
  while (cache.size > LRU_MAX) {
    const oldest = cache.keys().next().value as string | undefined;
    if (!oldest) break;
    const e = cache.get(oldest);
    cache.delete(oldest);
    if (e) URL.revokeObjectURL(e.url);
  }
}

function releaseSlot() {
  active = Math.max(0, active - 1);
  const next = waiters.shift();
  if (next) next();
}

async function acquireSlot(signal: AbortSignal) {
  if (active < CONCURRENCY) {
    active += 1;
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const resume = () => {
      signal.removeEventListener('abort', onAbort);
      active += 1;
      resolve();
    };
    const onAbort = () => {
      const i = waiters.indexOf(resume);
      if (i >= 0) waiters.splice(i, 1);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    waiters.push(resume);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function isRasterThumbCandidate(item: DavResource): boolean {
  if (item.isDir) return false;
  if (previewKind(item) !== 'image') return false;
  if (item.size != null && item.size > MAX_FILE_BYTES) return false;
  const name = item.name.toLowerCase();
  // Skip exotic / huge-document formats we won't downscale well.
  if (name.endsWith('.tif') || name.endsWith('.tiff') || name.endsWith('.heic') || name.endsWith('.heif')) {
    return false;
  }
  return true;
}

function isSvg(item: DavResource): boolean {
  const mime = (item.mime || '').toLowerCase();
  return mime.includes('svg') || item.name.toLowerCase().endsWith('.svg');
}

/**
 * Prefer the original blob when small / already within listing size (keeps
 * PNG/WebP alpha). Otherwise downscale to WebP (alpha + smaller than PNG);
 * fall back to PNG if the browser cannot encode WebP. Never JPEG (fills
 * alpha with black).
 */
async function canvasToThumbBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  const webp = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', 0.82),
  );
  if (webp && webp.size > 0 && webp.type.includes('webp')) return webp;
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
}

async function rasterize(blob: Blob): Promise<string> {
  if (blob.size <= PASS_THROUGH_BYTES) {
    return URL.createObjectURL(blob);
  }
  if (typeof createImageBitmap !== 'function') {
    return URL.createObjectURL(blob);
  }
  const bmp = await createImageBitmap(blob);
  try {
    if (bmp.width <= MAX_EDGE && bmp.height <= MAX_EDGE) {
      return URL.createObjectURL(blob);
    }
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return URL.createObjectURL(blob);
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    const out = await canvasToThumbBlob(canvas);
    return URL.createObjectURL(out || blob);
  } finally {
    bmp.close();
  }
}

export function peekListingThumb(item: DavResource): string | null {
  if (!isRasterThumbCandidate(item)) return null;
  return cache.get(cacheKey(item))?.url ?? null;
}

export function canListingThumb(item: DavResource): boolean {
  return isRasterThumbCandidate(item);
}

/**
 * Load a downscaled listing thumbnail for an image. Caller must pass an
 * AbortSignal (viewport leave / unmount). Resulting URLs are LRU-owned —
 * do not revoke them yourself unless you also clear the cache entry.
 */
export async function loadListingThumb(
  client: DavClient,
  item: DavResource,
  signal: AbortSignal,
): Promise<string | null> {
  if (!isRasterThumbCandidate(item)) return null;
  if (isSvg(item) && item.size != null && item.size > MAX_SVG_BYTES) return null;

  const key = cacheKey(item);
  const hit = cache.get(key);
  if (hit) {
    touch(key, hit.url);
    return hit.url;
  }

  const existing = inflight.get(key);
  if (existing) return existing;

  const job = (async () => {
    await acquireSlot(signal);
    try {
      if (signal.aborted) return null;
      const res = await client.get(item.path, signal);
      if (!res.ok) return null;
      const blob = await res.blob();
      if (signal.aborted) return null;
      if (blob.size > MAX_FILE_BYTES) return null;
      if (isSvg(item)) {
        if (blob.size > MAX_SVG_BYTES) return null;
        const url = URL.createObjectURL(blob);
        touch(key, url);
        return url;
      }
      const url = await rasterize(blob);
      touch(key, url);
      return url;
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return null;
      return null;
    } finally {
      inflight.delete(key);
      releaseSlot();
    }
  })();

  inflight.set(key, job);
  return job;
}

/** Drop cache when leaving a folder (optional memory hygiene). */
export function clearListingThumbs() {
  for (const e of cache.values()) URL.revokeObjectURL(e.url);
  cache.clear();
}
