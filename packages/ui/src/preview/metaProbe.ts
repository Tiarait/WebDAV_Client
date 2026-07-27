/**
 * Client-side media/text meta probes (ported from pred preview-meta-probe).
 * Callers pass an `update(id, label, value)` upsert into the preview sidebar.
 */
import { t } from '../i18n/index.js';

export type MetaUpdate = (id: string, label: string, value: string) => void;

function readAscii(view: DataView, start: number, len: number): string {
  let s = '';
  for (let i = 0; i < len; i++) {
    const c = view.getUint8(start + i);
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

interface ExifTags {
  Make?: string;
  Model?: string;
  DateTime?: string;
  DateTimeOriginal?: string;
  Orientation?: number;
  ExifImageWidth?: number;
  ExifImageHeight?: number;
}

function parseExifTags(view: DataView, tiffStart: number, little: boolean): ExifTags {
  const tags: ExifTags = {};
  const ifdOffset = tiffStart + view.getUint32(tiffStart + 4, little);
  if (ifdOffset + 2 > view.byteLength) return tags;
  const count = view.getUint16(ifdOffset, little);
  for (let i = 0; i < count; i++) {
    const entry = ifdOffset + 2 + i * 12;
    if (entry + 12 > view.byteLength) break;
    const tag = view.getUint16(entry, little);
    const type = view.getUint16(entry + 2, little);
    const num = view.getUint32(entry + 4, little);
    const valOff = entry + 8;
    let val: string | number | null = null;
    if (type === 2) {
      const off = num > 4 ? tiffStart + view.getUint32(valOff, little) : valOff;
      if (off + num <= view.byteLength) val = readAscii(view, off, num).trim();
    } else if (type === 3 && num === 1) {
      val = view.getUint16(valOff, little);
    } else if (type === 4 && num === 1) {
      val = view.getUint32(valOff, little);
    }
    if (val == null) continue;
    if (tag === 0x010f) tags.Make = String(val);
    else if (tag === 0x0110) tags.Model = String(val);
    else if (tag === 0x0132) tags.DateTime = String(val);
    else if (tag === 0x9003) tags.DateTimeOriginal = String(val);
    else if (tag === 0x0112) tags.Orientation = Number(val);
    else if (tag === 0xa002) tags.ExifImageWidth = Number(val);
    else if (tag === 0xa003) tags.ExifImageHeight = Number(val);
  }
  return tags;
}

function parseJpegExif(buffer: ArrayBuffer): ExifTags | null {
  const view = new DataView(buffer);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;
  let off = 2;
  while (off + 4 < view.byteLength) {
    if (view.getUint8(off) !== 0xff) return null;
    const marker = view.getUint8(off + 1);
    const len = view.getUint16(off + 2);
    if (marker === 0xe1 && len > 10) {
      const sig = readAscii(view, off + 4, 6);
      if (sig !== 'Exif') return null;
      const tiffStart = off + 10;
      if (tiffStart + 8 >= view.byteLength) return null;
      const endian = view.getUint16(tiffStart);
      const little = endian === 0x4949;
      if (endian !== 0x4949 && endian !== 0x4d4d) return null;
      return parseExifTags(view, tiffStart, little);
    }
    if (marker === 0xda) break;
    off += 2 + len;
  }
  return null;
}

export function formatDuration(seconds: number): string {
  if (!isFinite(seconds) || seconds <= 0) return '';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatBitrate(bps: number): string {
  if (!isFinite(bps) || bps <= 0) return '';
  if (bps >= 1e6) return `${(bps / 1e6).toFixed(2)} Mbps`;
  if (bps >= 1e3) return `${Math.round(bps / 1e3)} kbps`;
  return `${Math.round(bps)} bps`;
}

/** JPEG EXIF extras from the first ~64KB of the file. */
export function probeImageExtraMeta(buffer: ArrayBuffer, update: MetaUpdate): void {
  try {
    const slice = buffer.byteLength > 65536 ? buffer.slice(0, 65536) : buffer;
    const exif = parseJpegExif(slice);
    if (!exif) return;
    if (exif.Make || exif.Model) {
      update('camera', t('Camera'), [exif.Make, exif.Model].filter(Boolean).join(' '));
    }
    const taken = exif.DateTimeOriginal || exif.DateTime;
    if (taken) update('dateTaken', t('Date taken'), taken);
    if (exif.Orientation && exif.Orientation !== 1) {
      const labels = [
        '',
        '',
        t('Mirrored'),
        t('Rotated 180°'),
        t('Mirrored'),
        t('Rotated 90° CCW'),
        t('Mirrored'),
        t('Rotated 90° CW'),
      ];
      update('orientation', t('Orientation'), labels[exif.Orientation] || String(exif.Orientation));
    }
  } catch {
    /* ignore corrupt EXIF */
  }
}

export function probeTextExtraMeta(
  text: string,
  update: MetaUpdate,
  opts: { type?: string; mime?: string | null } = {},
): void {
  if (text == null) return;
  const lines = String(text).split(/\n/).length;
  update('lineCount', t('Lines'), String(lines));
  update('charCount', t('Characters'), String(text.length));
  const words = String(text).trim() ? String(text).trim().split(/\s+/).length : 0;
  update('wordCount', t('Words'), String(words));
  const mimeType = opts.mime || opts.type || '';
  if (/json/i.test(mimeType)) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        update('structure', t('Structure'), `${t('Array')} (${parsed.length})`);
      } else if (parsed && typeof parsed === 'object') {
        update(
          'structure',
          t('Structure'),
          `${t('Object')} (${Object.keys(parsed).length} ${t('keys')})`,
        );
      }
    } catch {
      /* invalid JSON — skip structure */
    }
  }
}

export function probeSvgExtraMeta(svgText: string, update: MetaUpdate): void {
  if (!svgText) return;
  const viewBox = svgText.match(/viewBox=["']([^"']+)["']/i);
  if (viewBox) update('viewBox', t('View box'), viewBox[1]!);
  const w = svgText.match(/\bwidth=["']([\d.]+)/i);
  const h = svgText.match(/\bheight=["']([\d.]+)/i);
  if (w && h) update('dimensions', t('Dimensions'), `${w[1]}×${h[1]}`);
}

export function probePdfExtraMeta(buffer: ArrayBuffer, update: MetaUpdate): void {
  try {
    const head = new TextDecoder().decode(buffer.slice(0, Math.min(buffer.byteLength, 512)));
    const m = head.match(/%PDF-(\d+\.\d+)/);
    if (m) update('pdfVersion', t('PDF version'), m[1]!);
  } catch {
    /* ignore */
  }
}

export function probeMediaExtraMeta(
  el: HTMLImageElement | HTMLVideoElement | HTMLAudioElement,
  ctx: { size?: number | null; mime?: string | null },
  type: string,
  update: MetaUpdate,
): void {
  const mime = ctx.mime || type || '';
  if (mime) update('format', t('Format'), mime.split(';')[0]!.trim());

  const img = el as HTMLImageElement & HTMLVideoElement;
  const w = img.videoWidth || img.naturalWidth;
  const h = img.videoHeight || img.naturalHeight;
  if (w && h) update('dimensions', t('Dimensions'), `${w}×${h}`);

  const duration = (el as HTMLMediaElement).duration;
  if (isFinite(duration) && duration > 0) {
    update('duration', t('Duration'), formatDuration(duration));
    if (typeof ctx.size === 'number' && ctx.size > 0 && /^(video|audio)\//i.test(type || '')) {
      update('bitrate', t('Bitrate'), formatBitrate((ctx.size * 8) / duration));
    }
  }

  if (img.videoWidth && typeof img.getVideoPlaybackQuality === 'function') {
    try {
      const q = img.getVideoPlaybackQuality();
      if (q.totalVideoFrames > 0 && duration > 0) {
        const fps = Math.round(q.totalVideoFrames / duration);
        if (fps > 0 && fps < 240) update('frameRate', t('Frame rate'), `${fps} fps`);
      }
    } catch {
      /* ignore */
    }
  }
}

export function isSvgName(name: string, mime?: string | null): boolean {
  return /\.svg(\?|$)/i.test(name) || /image\/svg/i.test(mime || '');
}
