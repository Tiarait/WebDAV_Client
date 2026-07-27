/** Brief window after dismissing a popover — listing must ignore the same gesture. */
let suppressUntil = 0;

export function listingGesturesSuppressed(): boolean {
  return performance.now() < suppressUntil;
}

function armSuppress(ms = 500) {
  suppressUntil = performance.now() + ms;
}

/**
 * Close a popover on outside primary-button press without letting the same
 * gesture hit listing/marquee (which would clear multi-selection).
 */
export function bindOutsideDismiss(
  isInside: (target: EventTarget | null) => boolean,
  dismiss: () => void,
): () => void {
  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    if (isInside(e.target)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    armSuppress();
    dismiss();
    const swallow = (ev: Event) => {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      document.removeEventListener('pointerup', swallow, true);
      document.removeEventListener('click', swallow, true);
    };
    document.addEventListener('pointerup', swallow, true);
    document.addEventListener('click', swallow, true);
  };
  document.addEventListener('pointerdown', onPointerDown, true);
  return () => document.removeEventListener('pointerdown', onPointerDown, true);
}
