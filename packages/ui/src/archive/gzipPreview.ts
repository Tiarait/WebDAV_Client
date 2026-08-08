import { gunzipSync } from 'fflate';
import { t } from '../i18n/index.js';
import { gzipInnerFileName, isPlainGzipFile } from './formatDetect.js';

export interface GunzipPreviewResult {
  bytes: Uint8Array;
  /** Name used for previewKind / mime guessing (`.gz` stripped). */
  innerName: string;
}

/**
 * Inflate a plain `.gz` payload for in-app preview.
 * Caller must pass the full gzip file bytes (capped fetch).
 */
export function inflateGzipForPreview(
  fileName: string,
  data: Uint8Array,
): GunzipPreviewResult {
  if (!isPlainGzipFile(fileName)) {
    throw new Error(t('This archive format cannot be browsed in the app.'));
  }
  const innerName = gzipInnerFileName(fileName) || fileName.replace(/\.gz$/i, '');
  try {
    const bytes = gunzipSync(data);
    return { bytes, innerName };
  } catch (e) {
    throw new Error(
      e instanceof Error && e.message
        ? e.message
        : t('Archive is damaged or not a valid GZIP file.'),
    );
  }
}
