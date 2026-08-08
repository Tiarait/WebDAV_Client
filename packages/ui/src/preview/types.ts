import type { DavResource } from '@webdav-client/core';
import { gzipInnerFileName } from '../archive/formatDetect.js';
import { isPlaylistText, isTextFile } from '../editor/editable.js';

export type PreviewKind = 'image' | 'text' | 'pdf' | 'audio' | 'video';

const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico'];
/** Keep in sync with `format/fileTypeIcon.ts` VIDEO / AUDIO sets. */
const AUDIO_EXTS = ['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac', '.opus', '.wma', '.aiff'];
const VIDEO_EXTS = ['.mp4', '.webm', '.ogv', '.mov', '.m4v', '.mkv', '.avi', '.wmv', '.flv'];

function ext(name: string): string {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i).toLowerCase() : '';
}

/**
 * MVP preview classifier. Order matters: PDF and image win over the
 * broader text bucket (e.g. `.svg` is previewed as an image, not text).
 * Playlists (m3u) are text even when mime is `audio/*`.
 * Plain `.gz` files are classified by the name inside (e.g. `notes.txt.gz` → text).
 */
export function previewKind(item: DavResource): PreviewKind | null {
  if (item.isDir) return null;
  const gzInner = gzipInnerFileName(item.name);
  if (gzInner) {
    return previewKindForName(gzInner, null);
  }
  return previewKindForName(item.name, item.mime);
}

function previewKindForName(name: string, mimeRaw: string | null | undefined): PreviewKind | null {
  const mime = (mimeRaw || '').split(';')[0].trim().toLowerCase();
  const e = ext(name);

  if (mime === 'application/pdf' || e === '.pdf') return 'pdf';
  if (mime.startsWith('image/') || IMAGE_EXTS.includes(e)) return 'image';
  // Playlists before audio — otherwise audio/x-mpegurl becomes a media player.
  if (isPlaylistText(name, mimeRaw) || isTextFile(name, mimeRaw)) {
    return 'text';
  }
  if (mime.startsWith('audio/') || AUDIO_EXTS.includes(e)) return 'audio';
  if (mime.startsWith('video/') || VIDEO_EXTS.includes(e)) return 'video';
  return null;
}

export function isPreviewable(item: DavResource): boolean {
  return previewKind(item) != null;
}

/** HTML (and HTM) — can render in a sandbox iframe and toggle to source. */
export function isHtmlFile(name: string, mime?: string | null): boolean {
  const e = ext(name);
  if (e === '.html' || e === '.htm') return true;
  return /text\/html/i.test(mime || '');
}
