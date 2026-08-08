import { unzipSync, type UnzipFileInfo } from 'fflate';
import { t } from '../i18n/index.js';

export interface ZipEntry {
  /** Inner path with no trailing slash. */
  path: string;
  name: string;
  isDir: boolean;
  /** Uncompressed size (files). */
  size: number;
  /** Compressed payload size when known (ZIP). */
  compressedSize?: number;
  /** PKZIP compression method (0=store, 8=deflate, …). */
  compressionMethod?: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIR_SIGNATURE = 0x02014b50;

/**
 * fflate's public API doesn't expose the general-purpose bit flag, so we do a
 * light manual scan of the central directory just to detect ZipCrypto/AES
 * encrypted entries and fail with a clear message (password support is a
 * follow-up, not MVP).
 */
function hasEncryptedEntry(data: Uint8Array): boolean {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const scanBack = Math.min(data.length, 65557 + 22);
  let eocd = -1;
  for (let o = data.length - 22; o >= data.length - scanBack; o--) {
    if (o < 0) break;
    if (view.getUint32(o, true) === EOCD_SIGNATURE) {
      eocd = o;
      break;
    }
  }
  if (eocd < 0) return false;
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  for (let i = 0; i < count; i++) {
    if (offset + 46 > data.length || view.getUint32(offset, true) !== CENTRAL_DIR_SIGNATURE) break;
    const flag = view.getUint16(offset + 8, true);
    if (flag & 0x1) return true;
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return false;
}

/** List zip entries without decompressing file contents (filter always skips extraction). */
export function listZipEntries(data: Uint8Array): ZipEntry[] {
  if (hasEncryptedEntry(data)) {
    throw new Error(t('This archive is password-protected.'));
  }
  const entries: ZipEntry[] = [];
  try {
    unzipSync(data, {
      filter(file: UnzipFileInfo) {
        const isDir = file.name.endsWith('/');
        entries.push({
          path: file.name.replace(/\/+$/, ''),
          name: file.name,
          isDir,
          size: isDir ? 0 : file.originalSize,
          compressedSize: isDir ? undefined : file.size,
          compressionMethod: isDir ? undefined : file.compression,
        });
        return false;
      },
    });
  } catch (e) {
    throw new Error(
      e instanceof Error ? e.message : t('Archive is damaged or not a valid ZIP file.'),
    );
  }
  return entries;
}

/** Decompress a single entry's bytes by its exact stored name (may end without `/`). */
export function extractZipEntry(data: Uint8Array, entryName: string): Uint8Array {
  const out = unzipSync(data, { filter: (file) => file.name === entryName });
  const bytes = out[entryName];
  if (!bytes) throw new Error(t('File not found in archive.'));
  return bytes;
}
