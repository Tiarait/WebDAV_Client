import { DavError } from '@webdav-client/core';

export interface PutWithProgressOptions {
  url: string;
  headers: Record<string, string>;
  body: Blob;
  signal?: AbortSignal;
  /** 0–100 from `xhr.upload.onprogress` (lengthComputable). */
  onProgress?: (pct: number) => void;
}

/**
 * Browser PUT with upload progress (fetch has none).
 * Mirrors legacy `client/.../uploads.js` XHR path.
 */
export function putFileWithXhrProgress(
  opts: PutWithProgressOptions,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let settled = false;

    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      opts.signal?.removeEventListener('abort', onAbort);
      if (err) reject(err);
      else resolve();
    };

    const onAbort = () => {
      try {
        xhr.abort();
      } catch {
        /* ignore */
      }
      finish(new DOMException('Upload aborted', 'AbortError'));
    };

    if (opts.signal) {
      if (opts.signal.aborted) {
        onAbort();
        return;
      }
      opts.signal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      xhr.open('PUT', opts.url, true);
    } catch (e) {
      finish(e);
      return;
    }

    for (const [key, value] of Object.entries(opts.headers)) {
      if (value == null || value === '') continue;
      try {
        xhr.setRequestHeader(key, value);
      } catch {
        /* forbidden / invalid header name — skip */
      }
    }

    xhr.upload.onprogress = (e) => {
      if (!opts.onProgress || !e.lengthComputable || e.total <= 0) return;
      const pct = Math.round((e.loaded / e.total) * 100);
      opts.onProgress(Math.max(0, Math.min(100, pct)));
    };

    xhr.onerror = () => {
      finish(new Error('Network error'));
    };

    xhr.onload = () => {
      const status = xhr.status;
      if (status >= 200 && status < 300) {
        opts.onProgress?.(100);
        finish();
        return;
      }
      if (status === 0 && opts.signal?.aborted) {
        finish(new DOMException('Upload aborted', 'AbortError'));
        return;
      }
      finish(new DavError(status, xhr.statusText || 'Error', xhr.responseText || ''));
    };

    xhr.send(opts.body);
  });
}
