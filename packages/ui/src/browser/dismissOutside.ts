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

/**
 * Dismiss only when both pointerdown and click land on the backdrop element.
 * Avoids closing when the user starts selecting text inside a dialog/sheet
 * and releases the mouse on the backdrop (browser still fires `click` there).
 */
export function bindBackdropDismiss(
  getBackdrop: () => Element | null,
  dismiss: () => void,
): { bind: () => void; unbind: () => void } {
  let backdrop: Element | null = null;
  let pressedOnBackdrop = false;

  const onPointerDown = (e: Event) => {
    const pe = e as PointerEvent;
    if (pe.button !== 0) return;
    pressedOnBackdrop = pe.target === backdrop;
  };

  const onClick = (e: Event) => {
    if (!backdrop || e.target !== backdrop) return;
    if (!pressedOnBackdrop) return;
    pressedOnBackdrop = false;
    dismiss();
  };

  const unbind = () => {
    if (!backdrop) return;
    backdrop.removeEventListener('pointerdown', onPointerDown);
    backdrop.removeEventListener('click', onClick);
    backdrop = null;
    pressedOnBackdrop = false;
  };

  const bind = () => {
    unbind();
    backdrop = getBackdrop();
    if (!backdrop) return;
    backdrop.addEventListener('pointerdown', onPointerDown);
    backdrop.addEventListener('click', onClick);
  };

  return { bind, unbind };
}

/**
 * Vue-friendly guard for overlay / dialog backdrop clicks
 * (`e.target === e.currentTarget`, same idea as `@click.self`).
 */
export function createBackdropPressGuard() {
  let pressedOnBackdrop = false;
  return {
    onPointerDown(e: PointerEvent) {
      if (e.button !== 0) {
        pressedOnBackdrop = false;
        return;
      }
      pressedOnBackdrop = e.target === e.currentTarget;
    },
    /** True when this click should dismiss (press + release both on backdrop). */
    shouldDismiss(e: MouseEvent): boolean {
      const ok = pressedOnBackdrop && e.target === e.currentTarget;
      pressedOnBackdrop = false;
      return ok;
    },
  };
}
