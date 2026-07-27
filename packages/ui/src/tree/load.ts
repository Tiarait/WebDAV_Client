import { reactive } from 'vue';
import { joinPath, type DavClient, type DavResource } from '@webdav-client/core';
import {
  createRootNode,
  ensureDirSlash,
  findNode,
  mergeChildNodes,
  pathKey,
  relativeParts,
  type TreeNode,
} from './types.js';

function dirsFromListing(items: DavResource[]): TreeNode[] {
  return items
    .filter((i) => i.isDir)
    .map((i) =>
      reactive({
        name: i.name,
        path: ensureDirSlash(i.path),
        children: [] as TreeNode[],
        loaded: false,
        expanded: false,
        childCount: i.childCount,
      }),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function fetchDirChildren(
  client: DavClient,
  folderPath: string,
): Promise<{ folders: TreeNode[]; selfChildCount: number | null }> {
  const listing = await client.list(folderPath, 1);
  return {
    folders: dirsFromListing(listing.items),
    selfChildCount: listing.self?.childCount ?? null,
  };
}

export function applyChildCount(
  node: TreeNode,
  selfChildCount: number | null,
  entryCount: number,
): void {
  if (typeof selfChildCount === 'number') node.childCount = selfChildCount;
  else if (entryCount > 0) node.childCount = entryCount;
}

export async function loadNodeChildren(
  client: DavClient,
  node: TreeNode,
  { force = false } = {},
): Promise<void> {
  const { folders, selfChildCount } = await fetchDirChildren(client, node.path);
  node.children = force ? folders : mergeChildNodes(folders, node.children);
  node.loaded = true;
  applyChildCount(node, selfChildCount, folders.length);
}

/** Stub path segments without network I/O. */
export function ensurePathStubs(root: TreeNode, targetPath: string): void {
  const parts = relativeParts(targetPath);
  let parentPath = '/';
  let children = root.children;
  for (const part of parts) {
    const path = ensureDirSlash(joinPath(parentPath, part));
    let folder = children.find((c) => pathKey(c.path) === pathKey(path));
    if (!folder) {
      folder = reactive({
        name: part,
        path,
        children: [],
        loaded: false,
        expanded: true,
        childCount: null,
      });
      children.push(folder);
      children.sort((a, b) => a.name.localeCompare(b.name));
    } else {
      folder.expanded = true;
    }
    children = folder.children;
    parentPath = path;
  }
}

export async function hydratePath(
  client: DavClient,
  root: TreeNode,
  targetPath: string,
  { force = false } = {},
): Promise<void> {
  ensurePathStubs(root, targetPath);
  if (!root.loaded || force) {
    await loadNodeChildren(client, root, { force });
  }
  root.expanded = true;

  let parentPath = '/';
  for (const part of relativeParts(targetPath)) {
    const path = ensureDirSlash(joinPath(parentPath, part));
    const folder = findNode([root], path);
    if (!folder) break;
    folder.expanded = true;
    if (!folder.loaded || force) {
      await loadNodeChildren(client, folder, { force });
    }
    parentPath = path;
  }
}

export function seedChildren(
  root: TreeNode,
  folderPath: string,
  items: DavResource[],
): void {
  ensurePathStubs(root, folderPath);
  const node = findNode([root], folderPath);
  if (!node) return;
  const prev = new Map(node.children.map((c) => [pathKey(c.path), c]));
  node.children = dirsFromListing(items).map((f) => {
    const old = prev.get(pathKey(f.path));
    if (!old) return f;
    old.name = f.name;
    old.path = f.path;
    if (typeof f.childCount === 'number') old.childCount = f.childCount;
    return old;
  });
  node.loaded = true;
}

export function resetRoot(name: string): TreeNode {
  return reactive(createRootNode(name));
}
