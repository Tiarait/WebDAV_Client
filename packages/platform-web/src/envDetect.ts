/** Detect Android WebView / environments where FS Access picker is unreliable. */

export function isAndroidWebView(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  // Chromium WebView on Android: "; wv)" in UA.
  if (/Android/i.test(ua) && /; wv\)/i.test(ua)) return true;
  // Some embeds omit wv but set this.
  if (
    typeof (window as Window & { Android?: unknown }).Android !== 'undefined'
  ) {
    return true;
  }
  return false;
}

/** True when showSaveFilePicker is usable (not WebView / no API). */
export function canUseSaveFilePicker(): boolean {
  if (typeof window === 'undefined') return false;
  if (isAndroidWebView()) return false;
  return typeof (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker ===
    'function';
}
