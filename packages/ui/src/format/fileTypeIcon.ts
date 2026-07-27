/**
 * Listing file-type icon ids (CSS `data-icon`) + category for color.
 * One stroke pack — keep in sync with `styles/icons.css`.
 */

export type FileTypeKind =
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'html'
  | 'text'
  | 'code'
  | 'archive'
  | 'sheet'
  | 'doc'
  | 'file';

export type FileTypeIconId =
  | 'file-image'
  | 'file-video'
  | 'file-audio'
  | 'file-pdf'
  | 'file-html'
  | 'file-text'
  | 'file-code'
  | 'file-archive'
  | 'file-sheet'
  | 'file-doc'
  | 'file';

const IMAGE = new Set([
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  'svg',
  'bmp',
  'ico',
  'heic',
  'heif',
  'avif',
  'tif',
  'tiff',
]);
const VIDEO = new Set([
  'mp4',
  'mkv',
  'webm',
  'mov',
  'avi',
  'm4v',
  'ogv',
  'wmv',
  'flv',
]);
const AUDIO = new Set([
  'mp3',
  'm4a',
  'wav',
  'flac',
  'ogg',
  'aac',
  'opus',
  'wma',
  'aiff',
]);
const ARCHIVE = new Set([
  'zip',
  'rar',
  '7z',
  'tar',
  'gz',
  'tgz',
  'bz2',
  'xz',
  'iso',
]);
const HTML = new Set(['html', 'htm', 'xhtml']);
const CODE = new Set([
  'js',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'jsx',
  'vue',
  'svelte',
  'css',
  'scss',
  'less',
  'json',
  'yml',
  'yaml',
  'toml',
  'xml',
  'py',
  'rb',
  'go',
  'rs',
  'java',
  'kt',
  'swift',
  'c',
  'h',
  'cpp',
  'hpp',
  'cs',
  'php',
  'sh',
  'bash',
  'zsh',
  'ps1',
  'sql',
  'graphql',
  'dockerfile',
]);
const TEXT = new Set(['txt', 'md', 'markdown', 'rst', 'log', 'csv', 'rtf']);
const SHEET = new Set(['xls', 'xlsx', 'ods', 'numbers']);
const DOC = new Set(['doc', 'docx', 'odt', 'pages', 'rtf']);
const PDF = new Set(['pdf']);

export function fileExtLower(name: string): string {
  const i = name.lastIndexOf('.');
  if (i <= 0 || i === name.length - 1) return '';
  return name.slice(i + 1).toLowerCase();
}

export function fileTypeKind(name: string): FileTypeKind {
  const ext = fileExtLower(name);
  if (!ext) return 'file';
  if (IMAGE.has(ext)) return 'image';
  if (VIDEO.has(ext)) return 'video';
  if (AUDIO.has(ext)) return 'audio';
  if (PDF.has(ext)) return 'pdf';
  if (HTML.has(ext)) return 'html';
  if (ARCHIVE.has(ext)) return 'archive';
  if (CODE.has(ext)) return 'code';
  if (SHEET.has(ext)) return 'sheet';
  if (DOC.has(ext)) return 'doc';
  if (TEXT.has(ext)) return 'text';
  return 'file';
}

const KIND_ICON: Record<FileTypeKind, FileTypeIconId> = {
  image: 'file-image',
  video: 'file-video',
  audio: 'file-audio',
  pdf: 'file-pdf',
  html: 'file-html',
  text: 'file-text',
  code: 'file-code',
  archive: 'file-archive',
  sheet: 'file-sheet',
  doc: 'file-doc',
  file: 'file',
};

export function fileTypeIconId(name: string): FileTypeIconId {
  return KIND_ICON[fileTypeKind(name)];
}
