/** Soft warn before loading; hard reject above this. Prefer getRuntimeLimits(). */
export const EDITOR_SOFT_LIMIT = 8 * 1024 * 1024;
/** Modern browsers handle tens of MB of text; prefer cleanup on close over tiny caps. */
export const EDITOR_HARD_LIMIT = 32 * 1024 * 1024;

/**
 * Above this (bytes or char length): default to plain text, no wrap,
 * lighter CodeMirror chrome, debounced parent sync / preview.
 */
export const EDITOR_PERF_LIMIT = 1.5 * 1024 * 1024;

/** Live markdown preview only uses the first N characters (HTML/SVG use full srcdoc). */
export const EDITOR_PREVIEW_MAX_CHARS = 120_000;

/** Debounce markdown render when preview is open (ms); scales up for large docs. */
export const EDITOR_PREVIEW_DEBOUNCE_MS = 180;
export const EDITOR_PREVIEW_DEBOUNCE_LARGE_MS = 450;

export function looksBinary(buf: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buf);
  const n = Math.min(bytes.length, 8192);
  for (let i = 0; i < n; i++) {
    if (bytes[i] === 0) return true;
  }
  return false;
}

export function decodeTextBuffer(buf: ArrayBuffer): { text: string; hadBom: boolean } {
  let text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  let hadBom = false;
  if (text.charCodeAt(0) === 0xfeff) {
    hadBom = true;
    text = text.slice(1);
  }
  return { text, hadBom };
}

/** UTF-8 payload for PUT; restores BOM when the original file had one. */
export function encodeTextForSave(text: string, hadBom: boolean): Blob {
  const payload = hadBom ? `\ufeff${text}` : text;
  return new Blob([payload], { type: 'text/plain; charset=utf-8' });
}

/** Ensure Content-Type carries charset=utf-8 for editor saves. */
export function contentTypeWithUtf8(mime?: string | null): string {
  const base = (mime || 'text/plain').split(';')[0]?.trim() || 'text/plain';
  if (/charset=/i.test(mime || '')) {
    // Normalize to utf-8 — editor buffer is always a JS UTF-16 string decoded as UTF-8.
    return `${base}; charset=utf-8`;
  }
  return `${base}; charset=utf-8`;
}

export function isMarkdownName(name: string, mime?: string | null): boolean {
  const lower = name.toLowerCase();
  const m = (mime || '').split(';')[0]?.trim().toLowerCase() || '';
  return (
    lower.endsWith('.md') ||
    lower.endsWith('.markdown') ||
    lower.endsWith('.mdown') ||
    m === 'text/markdown' ||
    m === 'text/x-markdown'
  );
}

export function isHtmlName(name: string, mime?: string | null): boolean {
  const lower = name.toLowerCase();
  const m = (mime || '').split(';')[0]?.trim().toLowerCase() || '';
  return lower.endsWith('.html') || lower.endsWith('.htm') || m === 'text/html';
}

export function isSvgName(name: string, mime?: string | null): boolean {
  const lower = name.toLowerCase();
  const m = (mime || '').split(';')[0]?.trim().toLowerCase() || '';
  return lower.endsWith('.svg') || m === 'image/svg+xml';
}

/** True when the buffer is large enough that we should prefer a lean editor. */
export function isPerfDoc(byteSize: number, textLen = 0): boolean {
  return byteSize >= EDITOR_PERF_LIMIT || textLen >= EDITOR_PERF_LIMIT;
}

/**
 * Fast UTF-8 byte length without allocating a Uint8Array.
 * For very large strings, samples chunks and extrapolates (~±2%).
 */
export function approxUtf8Bytes(text: string): number {
  const len = text.length;
  if (len === 0) return 0;
  if (len <= 64_000) return utf8BytesExact(text, 0, len);

  const sample = 8_000;
  const a = utf8BytesExact(text, 0, sample);
  const mid = Math.max(0, Math.floor(len / 2) - sample / 2);
  const b = utf8BytesExact(text, mid, mid + sample);
  const c = utf8BytesExact(text, len - sample, len);
  const avg = (a + b + c) / (sample * 3);
  return Math.round(avg * len);
}

function utf8BytesExact(text: string, from: number, to: number): number {
  let n = 0;
  for (let i = from; i < to; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      // Surrogate pair → 4 bytes
      n += 4;
      i += 1;
    } else n += 3;
  }
  return n;
}

/** Slice markdown/html source for preview; prefer cutting on a line boundary. */
export function previewSourceSlice(
  text: string,
  maxChars = EDITOR_PREVIEW_MAX_CHARS,
): { text: string; truncated: boolean } {
  if (text.length <= maxChars) return { text, truncated: false };
  let end = maxChars;
  const nl = text.lastIndexOf('\n', maxChars);
  if (nl > maxChars * 0.7) end = nl;
  return { text: text.slice(0, end), truncated: true };
}
