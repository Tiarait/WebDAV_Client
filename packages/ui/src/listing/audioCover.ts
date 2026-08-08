/**
 * Extract embedded cover art from the start of an audio file (no full download).
 * Supports ID3v2 APIC (MP3), FLAC METADATA_BLOCK_PICTURE, and MP4/M4A `covr`.
 */

function findAscii(hay: Uint8Array, needle: string, from = 0): number {
  const n = needle.length;
  outer: for (let i = from; i <= hay.length - n; i++) {
    for (let j = 0; j < n; j++) {
      if (hay[i + j] !== needle.charCodeAt(j)) continue outer;
    }
    return i;
  }
  return -1;
}

function synchsafeToInt(b0: number, b1: number, b2: number, b3: number): number {
  return ((b0 & 0x7f) << 21) | ((b1 & 0x7f) << 14) | ((b2 & 0x7f) << 7) | (b3 & 0x7f);
}

function sniffImageMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46
  ) {
    return 'image/gif';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function toBlobPart(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

function sliceCover(bytes: Uint8Array, start: number, end: number): Blob | null {
  if (start < 0 || end <= start || end > bytes.length) return null;
  const part = bytes.subarray(start, end);
  const mime = sniffImageMime(part);
  if (!mime) return null;
  return new Blob([toBlobPart(part)], { type: mime });
}

/** ID3v2.3 / v2.4 APIC frame. */
function extractId3Cover(bytes: Uint8Array): Blob | null {
  if (bytes.length < 10) return null;
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return null;
  const ver = bytes[3] ?? 0;
  const flags = bytes[5] ?? 0;
  const tagSize = synchsafeToInt(bytes[6]!, bytes[7]!, bytes[8]!, bytes[9]!);
  let offset = 10;
  if (flags & 0x40) {
    // Extended header — skip best-effort.
    if (bytes.length < offset + 4) return null;
    const ext =
      ver >= 4
        ? synchsafeToInt(bytes[offset]!, bytes[offset + 1]!, bytes[offset + 2]!, bytes[offset + 3]!)
        : ((bytes[offset]! << 24) |
            (bytes[offset + 1]! << 16) |
            (bytes[offset + 2]! << 8) |
            bytes[offset + 3]!);
    offset += Math.max(4, ext);
  }
  const end = Math.min(bytes.length, 10 + tagSize);
  while (offset + 10 <= end) {
    const id =
      String.fromCharCode(bytes[offset]!, bytes[offset + 1]!, bytes[offset + 2]!, bytes[offset + 3]!);
    if (id === '\0\0\0\0') break;
    let frameSize: number;
    if (ver >= 4) {
      frameSize = synchsafeToInt(
        bytes[offset + 4]!,
        bytes[offset + 5]!,
        bytes[offset + 6]!,
        bytes[offset + 7]!,
      );
    } else {
      frameSize =
        ((bytes[offset + 4]! << 24) |
          (bytes[offset + 5]! << 16) |
          (bytes[offset + 6]! << 8) |
          bytes[offset + 7]!) >>>
        0;
    }
    const frameStart = offset + 10;
    const frameEnd = frameStart + frameSize;
    if (frameSize <= 0 || frameEnd > end) break;
    if (id === 'APIC') {
      let p = frameStart;
      const encoding = bytes[p++] ?? 0;
      // MIME (latin1, null-terminated)
      let mimeEnd = p;
      while (mimeEnd < frameEnd && bytes[mimeEnd] !== 0) mimeEnd++;
      const mime = new TextDecoder('latin1').decode(bytes.subarray(p, mimeEnd)) || 'image/jpeg';
      p = mimeEnd + 1;
      if (p >= frameEnd) break;
      p += 1; // picture type
      // Description
      if (encoding === 0 || encoding === 3) {
        while (p < frameEnd && bytes[p] !== 0) p++;
        p += 1;
      } else {
        while (p + 1 < frameEnd && !(bytes[p] === 0 && bytes[p + 1] === 0)) p += 2;
        p += 2;
      }
      if (p >= frameEnd) break;
      const img = bytes.subarray(p, frameEnd);
      const sniffed = sniffImageMime(img);
      return new Blob([toBlobPart(img)], { type: sniffed || mime || 'image/jpeg' });
    }
    offset = frameEnd;
  }
  return null;
}

/** FLAC METADATA_BLOCK_PICTURE (type 6). */
function extractFlacCover(bytes: Uint8Array): Blob | null {
  if (bytes.length < 42) return null;
  if (findAscii(bytes, 'fLaC') !== 0) return null;
  let offset = 4;
  while (offset + 4 <= bytes.length) {
    const header = bytes[offset]!;
    const isLast = (header & 0x80) !== 0;
    const type = header & 0x7f;
    const size =
      ((bytes[offset + 1]! << 16) | (bytes[offset + 2]! << 8) | bytes[offset + 3]!) >>> 0;
    const start = offset + 4;
    const end = start + size;
    if (end > bytes.length) break;
    if (type === 6 && size > 32) {
      const block = bytes.subarray(start, end);
      let p = 4; // skip picture type
      const mimeLen =
        ((block[p]! << 24) | (block[p + 1]! << 16) | (block[p + 2]! << 8) | block[p + 3]!) >>> 0;
      p += 4;
      if (p + mimeLen + 4 > block.length) break;
      const mime = new TextDecoder('latin1').decode(block.subarray(p, p + mimeLen));
      p += mimeLen;
      const descLen =
        ((block[p]! << 24) | (block[p + 1]! << 16) | (block[p + 2]! << 8) | block[p + 3]!) >>> 0;
      p += 4 + descLen + 16; // desc + width/height/depth/colors
      if (p + 4 > block.length) break;
      const dataLen =
        ((block[p]! << 24) | (block[p + 1]! << 16) | (block[p + 2]! << 8) | block[p + 3]!) >>> 0;
      p += 4;
      if (p + dataLen > block.length) break;
      const img = block.subarray(p, p + dataLen);
      const sniffed = sniffImageMime(img);
      return new Blob([toBlobPart(img)], { type: sniffed || mime || 'image/jpeg' });
    }
    if (isLast) break;
    offset = end;
  }
  return null;
}

/**
 * Scan MP4/M4A atoms for `covr` (best-effort on a head buffer).
 * Looks for the covr box and takes the following image payload.
 */
function extractMp4Cover(bytes: Uint8Array): Blob | null {
  const idx = findAscii(bytes, 'covr');
  if (idx < 4) return null;
  // Atom size is 4 bytes before type; data often starts after type + version/flags.
  const atomStart = idx - 4;
  const atomSize =
    ((bytes[atomStart]! << 24) |
      (bytes[atomStart + 1]! << 16) |
      (bytes[atomStart + 2]! << 8) |
      bytes[atomStart + 3]!) >>>
    0;
  if (atomSize < 16 || atomStart + atomSize > bytes.length) {
    // Truncated head — search for JPEG/PNG magic after covr.
    const from = idx + 4;
    for (let i = from; i < Math.min(bytes.length - 3, from + 64); i++) {
      const jpeg = sliceCover(bytes, i, Math.min(bytes.length, i + 512 * 1024));
      if (jpeg) return jpeg;
      const png = bytes[i] === 0x89 ? sliceCover(bytes, i, Math.min(bytes.length, i + 512 * 1024)) : null;
      if (png) return png;
    }
    return null;
  }
  // Skip type(4) + version/flags(4) + optional data-type fields; sniff image.
  for (let i = idx + 4; i < Math.min(atomStart + atomSize, idx + 32); i++) {
    const cover = sliceCover(bytes, i, atomStart + atomSize);
    if (cover) return cover;
  }
  return null;
}

export function extractAudioCover(bytes: Uint8Array): Blob | null {
  return extractId3Cover(bytes) || extractFlacCover(bytes) || extractMp4Cover(bytes);
}
