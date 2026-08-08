import type { ZipEntry } from './zipList.js';

/** Minimal fields needed to build a browse tree. */
export type ArchiveListEntry = Pick<ZipEntry, 'path' | 'name' | 'isDir' | 'size'>;

export interface ArchiveTreeFile {
  name: string;
  /** Full inner path, no leading slash. */
  path: string;
  size: number;
}

export interface ArchiveTreeDir {
  name: string;
  /** Full inner path, no leading slash (root is `''`). */
  path: string;
  children: Map<string, ArchiveTreeDir>;
  files: ArchiveTreeFile[];
}

function sortByName<T extends { name: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/** Build a directory tree from a flat list of zip/tar entries. */
export function buildArchiveTree(entries: ArchiveListEntry[]): ArchiveTreeDir {
  const root: ArchiveTreeDir = { name: '', path: '', children: new Map(), files: [] };
  for (const entry of entries) {
    const raw = entry.path.replace(/\\/g, '/');
    const parts = raw.split('/').filter(Boolean);
    if (!parts.length) continue;
    let node = root;
    let builtPath = '';
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      builtPath = builtPath ? `${builtPath}/${part}` : part;
      const isLast = i === parts.length - 1;
      if (isLast && !entry.isDir) {
        node.files.push({ name: part, path: raw, size: entry.size });
        continue;
      }
      let child = node.children.get(part);
      if (!child) {
        child = { name: part, path: builtPath, children: new Map(), files: [] };
        node.children.set(part, child);
      }
      node = child;
    }
  }
  return root;
}

export function getNodeAt(root: ArchiveTreeDir, innerPath: string): ArchiveTreeDir | null {
  if (!innerPath) return root;
  let node = root;
  for (const part of innerPath.split('/').filter(Boolean)) {
    const next = node.children.get(part);
    if (!next) return null;
    node = next;
  }
  return node;
}

/** List the direct children (dirs, then files) at `innerPath`, both name-sorted. */
export function listChildren(
  root: ArchiveTreeDir,
  innerPath: string,
): { dirs: ArchiveTreeDir[]; files: ArchiveTreeFile[] } {
  const node = getNodeAt(root, innerPath);
  if (!node) return { dirs: [], files: [] };
  return { dirs: sortByName([...node.children.values()]), files: sortByName(node.files) };
}
