/** Shared folder-tree node (sidebar + move picker). Paths are DAV-relative with trailing `/`. */
export interface TreeNode {
  name: string;
  path: string;
  children: TreeNode[];
  loaded: boolean;
  expanded: boolean;
  childCount: number | null;
  expanding?: boolean;
}

export function pathKey(path: string): string {
  const s = decodeURIComponent(String(path || '/').replace(/\/+$/, '') || '');
  return `${s}/`;
}

export function ensureDirSlash(path: string): string {
  if (!path || path === '/') return '/';
  return path.endsWith('/') ? path : `${path}/`;
}

export function hasTreeSubfolders(node: TreeNode): boolean {
  if (node.loaded) return (node.children?.length || 0) > 0;
  if (node.childCount === 0) return false;
  return true;
}

export function createRootNode(name: string): TreeNode {
  return {
    name,
    path: '/',
    children: [],
    loaded: false,
    expanded: true,
    childCount: null,
  };
}

export function mergeChildNodes(fetched: TreeNode[], existing: TreeNode[]): TreeNode[] {
  const prev = new Map(existing.map((n) => [pathKey(n.path), n]));
  return fetched.map((f) => {
    const old = prev.get(pathKey(f.path));
    if (!old) return f;
    // Keep identity so in-flight expand/collapse still targets the live node.
    old.name = f.name;
    old.path = f.path;
    if (typeof f.childCount === 'number') old.childCount = f.childCount;
    return old;
  });
}

export function collapseSubtree(node: TreeNode): void {
  node.expanded = false;
  for (const child of node.children) collapseSubtree(child);
}

export function findNode(nodes: TreeNode[], path: string): TreeNode | null {
  const key = pathKey(path);
  for (const n of nodes) {
    if (pathKey(n.path) === key) return n;
    const found = findNode(n.children, path);
    if (found) return found;
  }
  return null;
}

export function relativeParts(targetPath: string): string[] {
  return ensureDirSlash(targetPath)
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .split('/')
    .filter(Boolean)
    .map(decodeURIComponent);
}
