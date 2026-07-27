/**
 * Archive format detection from file name — port of pred's format-detect.js.
 * MVP only browses ZIP-family containers; other kinds are recognized (so we
 * can still label them "archive") but are not browsable yet.
 */

const ZIP_EXTENSIONS = new Set([
  'zip',
  'jar',
  'apk',
  'epub',
  'war',
  'docx',
  'xlsx',
  'pptx',
  'odt',
  'ods',
  'odp',
  'kmz',
]);

const TAR_EXTENSIONS = new Set(['tar']);
const GZIP_TAR_EXTENSIONS = new Set(['tgz', 'tar.gz']);
const GZIP_EXTENSIONS = new Set(['gz', 'gzip']);
const UNSUPPORTED_EXTENSIONS = new Set(['7z', 'rar', 'bz2', 'xz', 'lz', 'zst', 'cab', 'iso']);

export type ArchiveKind = 'zip' | 'tar' | 'tar.gz' | 'gzip' | 'unsupported';

export interface ArchiveFormat {
  kind: ArchiveKind;
  ext: string;
}

export function extensionOf(fileName: string): string {
  const lower = String(fileName || '').toLowerCase();
  if (lower.endsWith('.tar.gz')) return 'tar.gz';
  const dot = lower.lastIndexOf('.');
  return dot >= 0 ? lower.slice(dot + 1) : '';
}

export function detectArchiveFormat(fileName: string): ArchiveFormat | null {
  const ext = extensionOf(fileName);
  if (ZIP_EXTENSIONS.has(ext)) return { kind: 'zip', ext };
  if (GZIP_TAR_EXTENSIONS.has(ext)) return { kind: 'tar.gz', ext };
  if (TAR_EXTENSIONS.has(ext)) return { kind: 'tar', ext };
  if (GZIP_EXTENSIONS.has(ext)) return { kind: 'gzip', ext };
  if (UNSUPPORTED_EXTENSIONS.has(ext)) return { kind: 'unsupported', ext };
  return null;
}

export function isArchiveFileName(fileName: string): boolean {
  return detectArchiveFormat(fileName) != null;
}

const BROWSABLE_KINDS = new Set<ArchiveKind>(['zip', 'tar', 'tar.gz']);

/** True for formats we can currently browse in-app (zip family, tar, tar.gz/tgz). */
export function isBrowsableArchive(fileName: string): boolean {
  const kind = detectArchiveFormat(fileName)?.kind;
  return !!kind && BROWSABLE_KINDS.has(kind);
}
