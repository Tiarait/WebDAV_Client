import type { DavResource } from '@webdav-client/core';

export type PreviewKind = 'image' | 'text' | 'pdf' | 'audio' | 'video';

const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico'];
const TEXT_EXTS = [
  '.txt',
  '.md',
  '.json',
  '.xml',
  '.css',
  '.js',
  '.ts',
  '.html',
  '.htm',
  '.vue',
  '.yml',
  '.yaml',
  '.csv',
  '.log',
  '.svg',
];
const AUDIO_EXTS = ['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac'];
const VIDEO_EXTS = ['.mp4', '.webm', '.ogv', '.mov', '.m4v'];

function ext(name: string): string {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i).toLowerCase() : '';
}

/**
 * MVP preview classifier. Order matters: PDF and image win over the
 * broader text bucket (e.g. `.svg` is previewed as an image, not text).
 */
export function previewKind(item: DavResource): PreviewKind | null {
  if (item.isDir) return null;
  const mime = (item.mime || '').split(';')[0].trim().toLowerCase();
  const e = ext(item.name);

  if (mime === 'application/pdf' || e === '.pdf') return 'pdf';
  if (mime.startsWith('image/') || IMAGE_EXTS.includes(e)) return 'image';
  if (mime.startsWith('audio/') || AUDIO_EXTS.includes(e)) return 'audio';
  if (mime.startsWith('video/') || VIDEO_EXTS.includes(e)) return 'video';
  if (mime.startsWith('text/') || TEXT_EXTS.includes(e)) return 'text';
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
