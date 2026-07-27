import { reactive, ref, shallowRef, triggerRef } from 'vue';
import type { DavClient, DavResource } from '@webdav-client/core';
import {
  hydratePath,
  loadNodeChildren,
  resetRoot,
  seedChildren,
} from '../tree/load.js';
import {
  collapseSubtree,
  findNode,
  pathKey,
  type TreeNode,
} from '../tree/types.js';

export function useFolderTree(rootName = 'WebDAV') {
  const root = shallowRef<TreeNode>(reactive(resetRoot(rootName)));
  /** Bumped on every structural/UI change so computed `treeRoots` always invalidates. */
  const revision = ref(0);
  const activePath = shallowRef('/');

  function bump() {
    revision.value += 1;
    triggerRef(root);
  }

  function setRootName(name: string) {
    root.value.name = name;
    bump();
  }

  function clear(name = rootName) {
    root.value = reactive(resetRoot(name));
    activePath.value = '/';
    bump();
  }

  async function openAt(client: DavClient, path: string, { force = false } = {}) {
    activePath.value = path;
    await hydratePath(client, root.value, path, { force });
    bump();
  }

  async function refresh(client: DavClient) {
    await openAt(client, activePath.value, { force: true });
  }

  function seed(folderPath: string, items: DavResource[]) {
    seedChildren(root.value, folderPath, items);
    activePath.value = folderPath;
    bump();
  }

  function setActive(path: string) {
    activePath.value = path;
    bump();
  }

  async function toggleExpand(client: DavClient, nodeOrPath: TreeNode | string) {
    const path = typeof nodeOrPath === 'string' ? nodeOrPath : nodeOrPath.path;
    const live = () => find(path);

    let n = live();
    if (!n) return;

    if (n.loaded) {
      if (n.expanded) collapseSubtree(n);
      else n.expanded = true;
      bump();
      return;
    }
    n.expanding = true;
    bump();
    try {
      await loadNodeChildren(client, n);
      n = live() ?? n;
      n.expanded = true;
      n.loaded = true;
    } finally {
      n = live() ?? n;
      n.expanding = false;
      bump();
    }
  }

  function isActive(node: TreeNode): boolean {
    return pathKey(node.path) === pathKey(activePath.value);
  }

  function find(path: string): TreeNode | null {
    return findNode([root.value], path);
  }

  return {
    root,
    revision,
    activePath,
    setRootName,
    clear,
    openAt,
    refresh,
    seed,
    setActive,
    toggleExpand,
    isActive,
    find,
  };
}
