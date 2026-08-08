import type { DavClient, DavResource } from '@webdav-client/core';
import type { Platform } from '@webdav-client/platform-api';
import { getRuntimeLimits } from '../limits/runtimeLimits.js';
import { previewKind } from '../preview/types.js';
import {
  fetchServerListingThumb,
  resolveDirectListingFileUrl,
  resolveServerListingThumbUrl,
} from '../dav/serverThumbs.js';
import {
  ensureServerImageThumbsCapability,
} from '../dav/serverThumbsState.js';
import { isMediaThumbCandidate, loadMediaListingThumb } from './mediaThumb.js';

const MAX_SVG_BYTES = 2 * 1024 * 1024;
/** Skip canvas re-encode when original is already listing-sized. */
const PASS_THROUGH_BYTES = 180 * 1024;
/**
 * Max original size for a direct `<img src>` (no JS buffer). Same as pass-through:
 * already listing-sized — browser paints it; we do not pull multi‑MB tiles.
 */
const DIRECT_LISTING_MAX = PASS_THROUGH_BYTES;
const MAX_EDGE = 360;
const CONCURRENCY = 2;
/** Keep thumbs across folder navigation; keyed by server+path. */
const LRU_MAX = 160;

type CacheEntry = { url: string; touch: number };

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<string | null>>();
let active = 0;
const waiters: Array<() => void> = [];

function cacheKey(baseUrl: string, item: DavResource): string {
  // v13: /api/dav thumbs via wd_target_base query (media-safe).
  return `v13|${baseUrl}|${item.path}|${item.etag || ''}|${item.size ?? ''}|${item.modified || ''}`;
}

function touch(key: string, url: string) {
  cache.delete(key);
  cache.set(key, { url, touch: Date.now() });
  while (cache.size > LRU_MAX) {
    const oldest = cache.keys().next().value as string | undefined;
    if (!oldest) break;
    const e = cache.get(oldest);
    cache.delete(oldest);
    if (e?.url.startsWith('blob:')) URL.revokeObjectURL(e.url);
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
  if (item.size != null && item.size > getRuntimeLimits().thumbsBytes) return false;
  const name = item.name.toLowerCase();
  if (name.endsWith('.tif') || name.endsWith('.tiff') || name.endsWith('.heic') || name.endsWith('.heif')) {
    return false;
  }
  return true;
}

/** Prefer server JPEG when Dav advertises x-thumb, or item has oc:has-preview. */
function canUseServerThumb(item: DavResource, serverAdvertised: boolean): boolean {
  if (item.hasPreview === false) return false;
  if (item.isDir) return false;
  // Per-file preview flag is enough to try ?preview=1 even without DAV token.
  if (item.hasPreview === true) return true;
  if (!serverAdvertised) return false;
  if (isRasterThumbCandidate(item)) return true;
  if (isMediaThumbCandidate(item) && previewKind(item) === 'video') return true;
  return false;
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

async function blobToThumbUrl(blob: Blob, raster: boolean): Promise<string> {
  if (!raster) return URL.createObjectURL(blob);
  return rasterize(blob);
}

/**
 * Listing SVG thumb.
 * Desktop WKWebView often won't paint `blob:` / `data:` SVG in listing <img>
 * (sheet works via asset protocol). Use createPreviewUrl there; elsewhere rasterize.
 */
async function svgToListingThumbUrl(
  blob: Blob,
  fileName: string,
  platform?: Platform | null,
): Promise<string | null> {
  const typed =
    blob.type && /svg/i.test(blob.type)
      ? blob
      : new Blob([blob], { type: 'image/svg+xml' });

  if (platform?.shell.kind === 'desktop' && platform.shell.createPreviewUrl) {
    try {
      const name = /\.svg$/i.test(fileName) ? fileName : `${fileName}.svg`;
      const preview = await platform.shell.createPreviewUrl(name, typed);
      return preview.url;
    } catch {
      /* fall through */
    }
  }

  let dataUrl: string | null = null;
  try {
    const text = await typed.text();
    if (!text || text.length > MAX_SVG_BYTES) return null;
    const safe = text.replace(/<script\b[\s\S]*?<\/script>/gi, '');
    dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(safe)}`;
  } catch {
    return null;
  }

  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('svg decode'));
      img.src = dataUrl!;
    });
    const iw = img.naturalWidth || img.width || MAX_EDGE;
    const ih = img.naturalHeight || img.height || MAX_EDGE;
    if (!iw || !ih) return dataUrl;
    const scale = Math.min(1, MAX_EDGE / Math.max(iw, ih));
    const w = Math.max(1, Math.round(iw * scale));
    const h = Math.max(1, Math.round(ih * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return dataUrl;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const out = await canvasToThumbBlob(canvas);
    if (out && out.size > 0) return URL.createObjectURL(out);
  } catch {
    /* keep data URL */
  }
  return dataUrl;
}

export function peekListingThumb(
  item: DavResource,
  client?: DavClient | null,
): string | null {
  if (!canListingThumb(item)) return null;
  const base = client?.baseUrl || '';
  return cache.get(cacheKey(base, item))?.url ?? null;
}

/** Drop one cache entry (e.g. direct URL failed in `<img>` → retry via blob). */
export function forgetListingThumb(
  item: DavResource,
  client?: DavClient | null,
): void {
  const key = cacheKey(client?.baseUrl || '', item);
  const e = cache.get(key);
  cache.delete(key);
  if (e?.url.startsWith('blob:')) URL.revokeObjectURL(e.url);
  inflight.delete(key);
}

export function canListingThumb(item: DavResource): boolean {
  return isRasterThumbCandidate(item) || isMediaThumbCandidate(item);
}

export type ThumbLoadOpts = {
  platform?: Platform | null;
  /** Skip direct media URL; authenticated GET → blob (after `<img>` error). */
  preferBlob?: boolean;
};

/**
 * Load a listing thumbnail (image / video frame / audio cover).
 * Caller must pass an AbortSignal (viewport leave / unmount). Resulting URLs
 * are LRU-owned — do not revoke them yourself unless you also clear the cache.
 */
export async function loadListingThumb(
  client: DavClient,
  item: DavResource,
  signal: AbortSignal,
  opts: ThumbLoadOpts = {},
): Promise<string | null> {
  if (!canListingThumb(item)) return null;
  if (isSvg(item) && item.size != null && item.size > MAX_SVG_BYTES) return null;

  const key = cacheKey(client.baseUrl, item);
  const hit = cache.get(key);
  if (hit) {
    const remoteCached =
      !hit.url.startsWith('blob:') &&
      !hit.url.startsWith('data:') &&
      !hit.url.startsWith('asset:');
    if (opts.preferBlob && remoteCached) {
      cache.delete(key);
    } else {
      touch(key, hit.url);
      return hit.url;
    }
  }

  const existing = inflight.get(key);
  if (existing && !opts.preferBlob) return existing;

  const job = (async () => {
    try {
      // Probe before taking a concurrency slot — shared OPTIONS, all tiles wait once.
      const serverAdvertised = await ensureServerImageThumbsCapability(client);
      if (signal.aborted) return null;

      // Server thumb as `<img src>` when proxy/cookies (or no auth) — no blob copy.
      // Do this before acquireSlot: resolution is sync; the browser loads the image.
      if (
        canUseServerThumb(item, serverAdvertised) &&
        !opts.preferBlob
      ) {
        const direct = resolveServerListingThumbUrl(
          client,
          item,
          opts.platform,
        );
        if (direct) {
          touch(key, direct);
          return direct;
        }
      }

      // Small originals: media-safe `<img src>` (proxy/public) — no GET→blob/canvas.
      if (
        !opts.preferBlob &&
        item.size != null &&
        item.size > 0 &&
        item.size <= DIRECT_LISTING_MAX &&
        (isRasterThumbCandidate(item) || isSvg(item))
      ) {
        const direct = resolveDirectListingFileUrl(
          client,
          item,
          opts.platform,
        );
        if (direct) {
          touch(key, direct);
          return direct;
        }
      }

      await acquireSlot(signal);
      try {
        if (signal.aborted) return null;

        // Server-side thumbs (Dav: x-thumb / oc:has-preview) — skip Range / canvas.
        if (canUseServerThumb(item, serverAdvertised)) {
          try {
            const serverBlob = await fetchServerListingThumb(
              client,
              item,
              opts.platform,
              signal,
            );
            if (serverBlob && !signal.aborted) {
              // Server may return SVG bytes for .svg — same WKWebView blob: issue.
              if (isSvg(item) || /svg/i.test(serverBlob.type || '')) {
                const url = await svgToListingThumbUrl(
                  serverBlob,
                  item.name,
                  opts.platform,
                );
                if (url) {
                  touch(key, url);
                  return url;
                }
              } else {
                const url = URL.createObjectURL(serverBlob);
                touch(key, url);
                return url;
              }
            }
          } catch (err) {
            if ((err as { name?: string })?.name === 'AbortError') return null;
          }
          // Host offers server thumbs: never fall back to multi‑MB Range for media.
          // Small images may still use a capped full GET below.
          if (
            (serverAdvertised || item.hasPreview === true) &&
            isMediaThumbCandidate(item)
          ) {
            return null;
          }
        }

        if (isMediaThumbCandidate(item)) {
          // Only when the host does not offer server thumbs.
          const mediaBlob = await loadMediaListingThumb(
            client,
            item,
            opts.platform,
            signal,
          );
          if (!mediaBlob || signal.aborted) return null;
          const url = await blobToThumbUrl(
            mediaBlob,
            mediaBlob.type.startsWith('image/'),
          );
          touch(key, url);
          return url;
        }

        // Images: require a known size so we never full-GET an unbounded file.
        // SVG is usually tiny — allow unknown size up to MAX_SVG_BYTES after fetch.
        const maxThumb = getRuntimeLimits().thumbsBytes;
        if (!isSvg(item) && (item.size == null || item.size > maxThumb)) return null;
        if (isSvg(item) && item.size != null && item.size > MAX_SVG_BYTES) return null;
        const res = await client.get(item.path, signal);
        if (!res.ok) return null;
        const blob = await res.blob();
        if (signal.aborted) return null;
        if (!isSvg(item) && blob.size > maxThumb) return null;
        if (isSvg(item)) {
          if (blob.size > MAX_SVG_BYTES) return null;
          const url = await svgToListingThumbUrl(blob, item.name, opts.platform);
          if (!url || signal.aborted) return null;
          touch(key, url);
          return url;
        }
        const url = await rasterize(blob);
        touch(key, url);
        return url;
      } finally {
        releaseSlot();
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return null;
      return null;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, job);
  return job;
}

/** Drop all thumbs (disconnect / low-memory). Folder changes keep the LRU. */
export function clearListingThumbs() {
  for (const e of cache.values()) {
    if (e.url.startsWith('blob:')) URL.revokeObjectURL(e.url);
  }
  cache.clear();
  inflight.clear();
}
