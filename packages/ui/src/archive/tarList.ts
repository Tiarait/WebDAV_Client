/**
 * Flat ustar TAR listing/extraction — port of pred's `tar-listing.js`, minus
 * the range-fetch streaming (we already hold the whole buffer in memory,
 * same as the ZIP path).
 */

const BLOCK = 512;

export interface TarEntry {
  /** Inner path with no trailing slash. */
  path: string;
  name: string;
  isDir: boolean;
  size: number;
  /** Byte offset of the entry's data within the tar buffer (files only). */
  offset: number;
}

function isZeroBlock(block: Uint8Array): boolean {
  for (let i = 0; i < block.length; i++) {
    if (block[i] !== 0) return false;
  }
  return true;
}

function readTarString(block: Uint8Array, offset: number, len: number): string {
  let end = offset;
  const max = offset + len;
  while (end < max && block[end] !== 0) end++;
  return new TextDecoder().decode(block.subarray(offset, end)).trim();
}

function parseOctal(str: string): number {
  const trimmed = str.trim().replace(/\0/g, '');
  if (!trimmed) return 0;
  const n = parseInt(trimmed, 8);
  return Number.isFinite(n) ? n : 0;
}

interface TarHeader {
  name: string;
  size: number;
  type: string;
}

function parseTarHeader(block: Uint8Array): TarHeader | null {
  const name = readTarString(block, 0, 100);
  if (!name) return null;
  const sizeOctal = readTarString(block, 124, 12);
  const typeflag = block[156] ?? 0;
  const prefix = readTarString(block, 345, 155);
  const fullName = (prefix ? `${prefix}/${name}` : name).replace(/\/+$/, '');
  return { name: fullName, size: parseOctal(sizeOctal), type: String.fromCharCode(typeflag) };
}

/** Parse a plain (already-decompressed) ustar buffer into a flat entry list. */
export function listTarEntries(data: Uint8Array): TarEntry[] {
  const entries: TarEntry[] = [];
  let offset = 0;
  let emptyRuns = 0;

  while (offset + BLOCK <= data.length) {
    const block = data.subarray(offset, offset + BLOCK);
    if (isZeroBlock(block)) {
      emptyRuns += 1;
      offset += BLOCK;
      if (emptyRuns >= 2) break;
      continue;
    }
    emptyRuns = 0;
    const header = parseTarHeader(block);
    if (!header) throw new Error('Invalid TAR header.');
    const dataOffset = offset + BLOCK;
    if (header.name) {
      entries.push({
        path: header.name,
        name: header.name,
        isDir: header.type === '5' || header.name.endsWith('/'),
        size: header.size,
        offset: dataOffset,
      });
    }
    offset = dataOffset + Math.ceil(header.size / BLOCK) * BLOCK;
  }

  return entries;
}

export function extractTarEntry(data: Uint8Array, entry: TarEntry): Uint8Array {
  return data.subarray(entry.offset, entry.offset + entry.size);
}
