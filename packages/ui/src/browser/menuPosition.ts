/** Shared viewport-aware placement for Teleport / fixed inline menus. */

export type MenuPoint = { top: number; left: number };

const MARGIN = 8;

export function measureMenu(
  el: HTMLElement | null,
  fallbackW: number,
  fallbackH: number,
): { width: number; height: number } {
  return {
    width: Math.max(1, el?.offsetWidth || fallbackW),
    height: Math.max(1, el?.offsetHeight || fallbackH),
  };
}

/** Keep the whole box inside the viewport (after optional max-height scroll). */
export function clampToViewport(
  top: number,
  left: number,
  width: number,
  height: number,
  margin = MARGIN,
): MenuPoint {
  const maxTop = Math.max(margin, window.innerHeight - height - margin);
  const maxLeft = Math.max(margin, window.innerWidth - width - margin);
  return {
    top: Math.min(Math.max(margin, top), maxTop),
    left: Math.min(Math.max(margin, left), maxLeft),
  };
}

/**
 * Place a menu relative to an anchor control.
 * Opens below by default; flips above when there is more room (or preferAbove).
 */
export function placeAroundAnchor(
  anchor: DOMRect,
  menuW: number,
  menuH: number,
  opts: {
    gap?: number;
    preferAbove?: boolean;
    align?: 'left' | 'right';
  } = {},
): MenuPoint {
  const gap = opts.gap ?? 6;
  const spaceAbove = anchor.top - MARGIN;
  const spaceBelow = window.innerHeight - anchor.bottom - MARGIN;
  const openAbove = opts.preferAbove
    ? spaceAbove >= menuH || spaceAbove >= spaceBelow
    : spaceBelow < menuH && spaceAbove > spaceBelow;
  const top = openAbove ? anchor.top - menuH - gap : anchor.bottom + gap;
  const left = opts.align === 'right' ? anchor.right - menuW : anchor.left;
  return clampToViewport(top, left, menuW, menuH);
}

/** Context menu at pointer — grow down-right, then clamp into view. */
export function placeAtPointer(
  x: number,
  y: number,
  menuW: number,
  menuH: number,
): MenuPoint {
  return clampToViewport(y, x, menuW, menuH);
}

/** Flyout submenu beside a parent row; flips left/right and clamps vertically. */
export function placeSubmenu(
  anchor: DOMRect,
  menuW: number,
  menuH: number,
): MenuPoint {
  const prefersRight = anchor.right + 8 + menuW <= window.innerWidth - MARGIN;
  const left = prefersRight ? anchor.right + 8 : anchor.left - menuW - 8;
  return clampToViewport(anchor.top, left, menuW, menuH);
}
