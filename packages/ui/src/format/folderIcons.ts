/** Pred folder-icons.js */
export function folderIconId({
  childCount = null,
  expanded = false,
}: {
  childCount?: number | null;
  expanded?: boolean;
} = {}): string {
  const empty = childCount === 0;
  if (expanded) return empty ? 'folder-empty-open' : 'folder-open';
  return empty ? 'folder-empty' : 'folder';
}
