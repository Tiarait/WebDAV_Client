/**
 * Editable-file detection — subset port of pred's `editor.js` EDITABLE_EXTENSIONS/MIMES.
 * Used to decide whether the "Edit" menu action should be offered for a file.
 */

const EDITABLE_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'mdown', 'log', 'rst', 'csv', 'tsv',
  'json', 'jsonc', 'yaml', 'yml', 'toml', 'ini', 'conf', 'cfg', 'env', 'properties', 'sql',
  'html', 'htm', 'xml', 'xhtml', 'svg', 'xsl', 'plist',
  'js', 'cjs', 'mjs', 'jsx', 'ts', 'tsx', 'vue',
  'css', 'scss', 'sass', 'less',
  'sh', 'bash', 'zsh', 'bat', 'cmd', 'ps1',
  'py', 'pyw', 'rb', 'php', 'pl', 'java', 'kt', 'swift', 'go', 'cs', 'c', 'h', 'cpp', 'cc', 'rs',
]);

const EDITABLE_MIME_PATTERNS = [/^text\//i, /\+json$/i, /^application\/json$/i, /^application\/xml$/i];

function extensionOf(name: string): string {
  const clean = String(name || '').split(/[?#]/)[0] ?? '';
  const dot = clean.lastIndexOf('.');
  return dot > 0 && dot < clean.length - 1 ? clean.slice(dot + 1).toLowerCase() : '';
}

/** True when a file's extension (or mime, if given) is one we can safely open in a text editor. */
export function isEditableFile(name: string, mime?: string | null): boolean {
  if (mime && EDITABLE_MIME_PATTERNS.some((p) => p.test(mime))) return true;
  return EDITABLE_EXTENSIONS.has(extensionOf(name));
}
