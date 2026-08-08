import { formatBytes } from '@webdav-client/core';
import { t } from '../i18n/index.js';
import type { ArchiveKind } from './formatDetect.js';
import type { ZipEntry } from './zipList.js';
import type { ArchiveTreeDir } from './tree.js';

export interface ArchiveSummary {
  kind: ArchiveKind;
  formatLabel: string;
  files: number;
  folders: number;
  /** Sum of entry uncompressed sizes (files only). */
  uncompressedSize: number;
  /** Archive on-disk / packed size when known. */
  packedSize: number | null;
  /** Unique compression method labels (ZIP). Empty for tar. */
  methods: string[];
  /**
   * Packed as percent of uncompressed (WinRAR-style).
   * Null when ratio is not meaningful (no sizes, plain tar, empty).
   */
  ratioPercent: number | null;
}

export interface ArchiveMetaRow {
  key: string;
  label: string;
  value: string;
}

const METHOD_LABELS: Record<number, string> = {
  0: 'Store',
  8: 'Deflate',
  9: 'Deflate64',
  12: 'BZIP2',
  14: 'LZMA',
  95: 'XZ',
  98: 'PPMd',
  99: 'AES',
};

export function zipMethodLabel(method: number): string {
  return METHOD_LABELS[method] || `Method ${method}`;
}

export function archiveFormatLabel(kind: ArchiveKind, ext?: string): string {
  switch (kind) {
    case 'zip':
      return (ext || 'zip').toUpperCase();
    case 'tar':
      return 'TAR';
    case 'tar.gz':
      return 'TAR.GZ';
    case 'gzip':
      return 'GZIP';
    default:
      return (ext || kind).toUpperCase();
  }
}

function countTree(node: ArchiveTreeDir): { files: number; folders: number } {
  let files = node.files.length;
  let folders = node.children.size;
  for (const child of node.children.values()) {
    const nested = countTree(child);
    files += nested.files;
    folders += nested.folders;
  }
  return { files, folders };
}

function collectMethods(
  entries: Array<Pick<ZipEntry, 'isDir' | 'compressionMethod'>>,
): string[] {
  const seen = new Set<number>();
  for (const entry of entries) {
    if (entry.isDir || entry.compressionMethod == null) continue;
    seen.add(entry.compressionMethod);
  }
  return [...seen]
    .sort((a, b) => a - b)
    .map(zipMethodLabel);
}

/**
 * Aggregate archive listing into display stats.
 * `packedSize` should be the archive file size on disk (DAV / Range probe).
 */
export function summarizeArchive(
  tree: ArchiveTreeDir,
  entries: Array<Pick<ZipEntry, 'isDir' | 'size' | 'compressionMethod'>>,
  opts: { kind: ArchiveKind; ext?: string; packedSize?: number | null },
): ArchiveSummary {
  const { files, folders } = countTree(tree);
  let uncompressedSize = 0;
  for (const entry of entries) {
    if (!entry.isDir) uncompressedSize += entry.size || 0;
  }

  const packedSize =
    opts.packedSize != null && opts.packedSize > 0 ? opts.packedSize : null;

  let ratioPercent: number | null = null;
  const compressible = opts.kind === 'zip' || opts.kind === 'tar.gz';
  if (compressible && packedSize != null && uncompressedSize > 0) {
    ratioPercent = Math.round((1000 * packedSize) / uncompressedSize) / 10;
  }

  return {
    kind: opts.kind,
    formatLabel: archiveFormatLabel(opts.kind, opts.ext),
    files,
    folders,
    uncompressedSize,
    packedSize,
    methods: opts.kind === 'zip' ? collectMethods(entries) : [],
    ratioPercent,
  };
}

function contentsLabel(summary: ArchiveSummary): string {
  const parts = [
    summary.folders ? t('%d folders', summary.folders) : null,
    summary.files ? t('%d files', summary.files) : null,
  ].filter(Boolean);
  return parts.join(', ') || t('%d items', 0);
}

/** Rows for preview sidebar / properties extras. */
export function archiveSummaryToMetaRows(summary: ArchiveSummary): ArchiveMetaRow[] {
  const rows: ArchiveMetaRow[] = [
    { key: 'archiveFormat', label: t('Format'), value: summary.formatLabel },
    { key: 'archiveContents', label: t('Contents'), value: contentsLabel(summary) },
  ];

  if (summary.uncompressedSize > 0) {
    rows.push({
      key: 'archiveUncompressed',
      label: t('Uncompressed size'),
      value: formatBytes(summary.uncompressedSize),
    });
  }

  if (summary.ratioPercent != null) {
    rows.push({
      key: 'archiveRatio',
      label: t('Compression ratio'),
      value: `${summary.ratioPercent}%`,
    });
  }

  if (summary.methods.length) {
    rows.push({
      key: 'archiveMethod',
      label: t('Compression'),
      value: summary.methods.join(', '),
    });
  }

  return rows;
}

/** Compact status line under the archive tree. */
export function archiveSummaryStatus(summary: ArchiveSummary): string {
  const parts = [contentsLabel(summary)];
  if (summary.uncompressedSize > 0) {
    parts.push(formatBytes(summary.uncompressedSize));
  }
  if (summary.ratioPercent != null) {
    parts.push(`${summary.ratioPercent}%`);
  }
  return parts.join(' · ');
}
