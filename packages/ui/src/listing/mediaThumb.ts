/**
 * Capture a listing thumbnail from video/audio without downloading the whole file.
 * Prefer DavClient Range (desktop native HTTP / web proxy) → blob URL → canvas.
 * Stream URL is a secondary path (needs CORS for canvas on cross-origin).
 */

import type { DavClient, DavResource } from '@webdav-client/core';
import type { Platform } from '@webdav-client/platform-api';
import { previewKind } from '../preview/types.js';
import {
  canUseMediaElementUrl,
  mediaElementUrl,
  resolveMediaElementUrl,
} from '../preview/streamUrl.js';
import { fetchDavByteRange } from './fetchByteRange.js';
import { extractAudioCover } from './audioCover.js';

/** Bytes to pull from the start for video decode / audio tags. */
const MEDIA_HEAD_BYTES = 3 * 1024 * 1024;
/** Desktop can afford a larger head — helps phone MP4s with late moov. */
const MEDIA_HEAD_BYTES_DESKTOP = 6 * 1024 * 1024;
const CAPTURE_TIMEOUT_MS = 8000;

function prepareRemote(
  client: DavClient,
  path: string,
  platform: Platform | null | undefined,
) {
  const prepared = client.prepareGet(path);
  if (platform?.adaptBrowserDavRequest) {
    return platform.adaptBrowserDavRequest(prepared.url, prepared.headers);
  }
  return prepared;
}

function isDesktop(platform: Platform | null | undefined): boolean {
  return platform?.shell.kind === 'desktop';
}

function isVideoItem(item: DavResource): boolean {
  return previewKind(item) === 'video';
}

function isAudioItem(item: DavResource): boolean {
  return previewKind(item) === 'audio';
}

export function isMediaThumbCandidate(item: DavResource): boolean {
  if (item.isDir) return false;
  return isVideoItem(item) || isAudioItem(item);
}

async function canvasFrameToBlob(video: HTMLVideoElement): Promise<Blob | null> {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h) return null;
  const max = 360;
  const scale = Math.min(1, max / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, cw, ch);
  const webp = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', 0.82),
  );
  if (webp && webp.size > 0) return webp;
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
}

function waitEvent(
  target: EventTarget,
  ok: string,
  fail: string,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('timeout'));
    }, timeoutMs);
    const onOk = () => {
      cleanup();
      resolve();
    };
    const onFail = () => {
      cleanup();
      reject(new Error(fail));
    };
    const onAbort = () => {
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const cleanup = () => {
      clearTimeout(timer);
      target.removeEventListener(ok, onOk);
      target.removeEventListener(fail, onFail);
      signal.removeEventListener('abort', onAbort);
    };
    target.addEventListener(ok, onOk, { once: true });
    target.addEventListener(fail, onFail, { once: true });
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** Seek + capture one frame from a playable video src (http or blob). */
async function captureVideoFrame(src: string, signal: AbortSignal): Promise<Blob | null> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.setAttribute('playsinline', '');
  // Needed so canvas capture is not tainted on cross-origin Range streams.
  // blob: URLs do not need (and should not set) crossOrigin.
  if (/^https?:\/\//i.test(src)) {
    video.crossOrigin = 'anonymous';
  }
  try {
    video.src = src;
    await waitEvent(video, 'loadeddata', 'error', signal, CAPTURE_TIMEOUT_MS);
    if (signal.aborted) return null;
    // Prefer an early frame: with Range/stream the browser only needs the start.
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const seekTo =
      duration > 1 ? Math.min(0.5, duration * 0.05) : duration > 0 ? Math.min(0.1, duration / 3) : 0;
    if (seekTo > 0) {
      try {
        video.currentTime = seekTo;
        await waitEvent(video, 'seeked', 'error', signal, CAPTURE_TIMEOUT_MS);
      } catch {
        // Fall through — capture whatever frame loadeddata already has.
      }
    }
    if (signal.aborted) return null;
    return await canvasFrameToBlob(video);
  } catch {
    return null;
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}

/** Prefer a demuxable MIME — wrong type (e.g. video/mp4 for .mkv) breaks thumbs. */
function guessVideoMime(item: DavResource): string {
  const mime = (item.mime || '').split(';')[0].trim().toLowerCase();
  if (mime.startsWith('video/')) return mime;
  const name = item.name.toLowerCase();
  if (name.endsWith('.webm')) return 'video/webm';
  if (name.endsWith('.ogv') || name.endsWith('.ogg')) return 'video/ogg';
  if (name.endsWith('.mov')) return 'video/quicktime';
  if (name.endsWith('.m4v')) return 'video/x-m4v';
  if (name.endsWith('.mkv')) return 'video/x-matroska';
  if (name.endsWith('.avi')) return 'video/x-msvideo';
  if (name.endsWith('.wmv')) return 'video/x-ms-wmv';
  if (name.endsWith('.flv')) return 'video/x-flv';
  return 'video/mp4';
}

async function captureFromBytes(
  bytes: Uint8Array,
  item: DavResource,
  signal: AbortSignal,
): Promise<Blob | null> {
  const mime = guessVideoMime(item);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mime });
  const url = URL.createObjectURL(blob);
  try {
    return await captureVideoFrame(url, signal);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function captureFromDavRange(
  client: DavClient,
  item: DavResource,
  platform: Platform | null | undefined,
  signal: AbortSignal,
): Promise<Blob | null> {
  const size = item.size;
  const cap = isDesktop(platform) ? MEDIA_HEAD_BYTES_DESKTOP : MEDIA_HEAD_BYTES;
  const headEnd = Math.min(cap, size != null && size > 0 ? size : cap) - 1;
  if (headEnd < 0) return null;
  const head = await fetchDavByteRange(client, item.path, 0, headEnd, signal);
  if (signal.aborted) return null;
  return captureFromBytes(head, item, signal);
}

function resolveStreamSrc(
  client: DavClient,
  item: DavResource,
  platform: Platform | null | undefined,
): string | null {
  const prepared = client.prepareGet(item.path);
  const remote = prepareRemote(client, item.path, platform);
  const stream =
    resolveMediaElementUrl(prepared, remote) ||
    (canUseMediaElementUrl(remote) ? mediaElementUrl(remote) : null);
  if (!stream) return null;
  if (/\/webdav-proxy/i.test(stream) || /\/webdav-proxy/i.test(remote.url)) {
    platform?.syncProxyAuth?.({ baseUrl: client.baseUrl });
  }
  return stream;
}

async function loadVideoThumb(
  client: DavClient,
  item: DavResource,
  platform: Platform | null | undefined,
  signal: AbortSignal,
): Promise<Blob | null> {
  const desktop = isDesktop(platform);

  // Desktop: native Range only — blob: canvas is clean, no CORS.
  // Cross-origin stream + crossOrigin=anonymous fails on typical LAN DAV
  // (no ACAO) and only burns the 8s capture timeout.
  if (desktop) {
    try {
      return await captureFromDavRange(client, item, platform, signal);
    } catch {
      return null;
    }
  }

  // Web: stream first (browser can seek to moov-at-end when CORS allows).
  const stream = resolveStreamSrc(client, item, platform);
  if (stream) {
    const frame = await captureVideoFrame(stream, signal);
    if (frame) return frame;
  }
  if (signal.aborted) return null;

  try {
    return await captureFromDavRange(client, item, platform, signal);
  } catch {
    return null;
  }
}

async function loadAudioCoverThumb(
  client: DavClient,
  item: DavResource,
  _platform: Platform | null | undefined,
  signal: AbortSignal,
): Promise<Blob | null> {
  const size = item.size;
  const headEnd =
    Math.min(MEDIA_HEAD_BYTES, size != null && size > 0 ? size : 512 * 1024) - 1;
  if (headEnd < 0) return null;
  const probeEnd = Math.min(headEnd, 1024 * 1024 - 1);
  const head = await fetchDavByteRange(client, item.path, 0, probeEnd, signal);
  if (signal.aborted) return null;
  return extractAudioCover(head);
}

export async function loadMediaListingThumb(
  client: DavClient,
  item: DavResource,
  platform: Platform | null | undefined,
  signal: AbortSignal,
): Promise<Blob | null> {
  if (isVideoItem(item)) return loadVideoThumb(client, item, platform, signal);
  if (isAudioItem(item)) return loadAudioCoverThumb(client, item, platform, signal);
  return null;
}
