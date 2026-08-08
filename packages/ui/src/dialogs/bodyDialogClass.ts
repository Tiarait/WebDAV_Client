/**
 * Nested modals/sheets share `body.dialog` (backdrop). Use hold/release so
 * closing a confirm on top of preview does not strip the class early.
 */
let holds = 0;

export function holdBodyDialog(): void {
  holds += 1;
  if (typeof document !== 'undefined') {
    document.body.classList.add('dialog');
  }
}

export function releaseBodyDialog(): void {
  holds = Math.max(0, holds - 1);
  if (holds === 0 && typeof document !== 'undefined') {
    document.body.classList.remove('dialog');
  }
}

/** Per-owner helper so open/close/unmount never double-release. */
export function createBodyDialogHold() {
  let holding = false;
  return {
    take() {
      if (holding) return;
      holding = true;
      holdBodyDialog();
    },
    drop() {
      if (!holding) return;
      holding = false;
      releaseBodyDialog();
    },
    get active() {
      return holding;
    },
  };
}
