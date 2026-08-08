/**
 * Shared text / editable extension + mime detection.
 * Aligned with modern WebDAV FS `client/…/editor.js` EDITABLE_* lists.
 */

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'mdown', 'log', 'rst', 'adoc', 'nfo',
  'csv', 'tsv', 'json', 'jsonc', 'yaml', 'yml', 'toml', 'ini', 'conf', 'cfg', 'env', 'properties', 'lock', 'sql',
  'html', 'htm', 'xml', 'xhtml', 'svg', 'svgz', 'xsl', 'plist',
  'js', 'cjs', 'mjs', 'jsx', 'ts', 'tsx', 'vue', 'svelte', 'map',
  'css', 'scss', 'sass', 'less',
  'sh', 'bash', 'zsh', 'bat', 'cmd', 'ps1', 'psm1',
  'py', 'pyw', 'rb', 'php', 'pl', 'java', 'kt', 'kts', 'swift', 'go', 'cs',
  'c', 'h', 'cpp', 'cc', 'cxx', 'hpp', 'hh', 'rs',
  'lua', 'graphql', 'gql', 'proto', 'tf', 'hcl', 'tex', 'bib', 'drawio',
  'm3u', 'm3u8', 'mcfunction',
]);

const TEXT_MIME_PATTERNS: Array<RegExp | string> = [
  /^text\//i,
  /^application\/x-empty$/i,
  /^application\/json$/i,
  /\+json$/i,
  /^application\/javascript$/i,
  /^application\/xml$/i,
  /^application\/sql$/i,
  /^application\/x-yaml$/i,
  /^application\/yaml$/i,
  /^audio\/x-m3u$/i,
  /^audio\/mpegurl$/i,
  /^audio\/x-mpegurl$/i,
  /^application\/vnd\.apple\.mpegurl$/i,
  /^application\/x-mpegURL$/i,
  /^image\/svg\+xml$/i,
];

export function extensionOf(name: string): string {
  const clean = String(name || '').split(/[?#]/)[0] ?? '';
  const dot = clean.lastIndexOf('.');
  return dot > 0 && dot < clean.length - 1 ? clean.slice(dot + 1).toLowerCase() : '';
}

function mimeMatchesText(mime: string): boolean {
  const m = mime.split(';')[0]?.trim() || '';
  if (!m) return false;
  return TEXT_MIME_PATTERNS.some((p) =>
    typeof p === 'string' ? p.toLowerCase() === m.toLowerCase() : p.test(m),
  );
}

/** Playlist / MPEGURL — text even when servers send `audio/*` mime. */
export function isPlaylistText(name: string, mime?: string | null): boolean {
  const ext = extensionOf(name);
  if (ext === 'm3u' || ext === 'm3u8') return true;
  const m = (mime || '').split(';')[0]?.trim().toLowerCase() || '';
  return /mpegurl|x-m3u/i.test(m);
}

/** True when a file should open as text preview / source. */
export function isTextFile(name: string, mime?: string | null): boolean {
  if (isPlaylistText(name, mime)) return true;
  if (mime && mimeMatchesText(mime)) return true;
  return TEXT_EXTENSIONS.has(extensionOf(name));
}

/** True when the Edit action should be offered. */
export function isEditableFile(name: string, mime?: string | null): boolean {
  return isTextFile(name, mime);
}
