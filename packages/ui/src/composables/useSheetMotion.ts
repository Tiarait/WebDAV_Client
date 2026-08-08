import { nextTick, onUnmounted, ref, watch, type Ref } from 'vue';
import { bindBackdropDismiss } from '../browser/dismissOutside.js';
import { createBodyDialogHold } from '../dialogs/bodyDialogClass.js';

const CLOSE_MS = 320;

/**
 * Pred sheet open/close: mount → double-rAF add `*-visible`, close → `*-closing` then emit.
 * Outside close: click on `.bg` (blurred backdrop), same as pred move/info/preview sheets.
 * Text-selection that starts inside the sheet and ends on `.bg` does not close.
 */
export function useSheetMotion(opts: {
  open: Ref<boolean> | (() => boolean);
  /** Called after close animation finishes (or immediately if never shown). */
  onRequestClose: () => void;
}) {
  const dialogRef = ref<HTMLDialogElement | null>(null);
  const mounted = ref(false);
  const visible = ref(false);
  const closing = ref(false);
  const bodyDialog = createBodyDialogHold();

  const bgDismiss = bindBackdropDismiss(
    () => document.querySelector('.bg'),
    () => {
      if (!readOpen() || !mounted.value || closing.value) return;
      void requestClose();
    },
  );

  function readOpen(): boolean {
    return typeof opts.open === 'function' ? opts.open() : opts.open.value;
  }

  watch(
    () => readOpen(),
    async (isOpen) => {
      if (isOpen) {
        closing.value = false;
        mounted.value = true;
        visible.value = false;
        bodyDialog.take();
        bgDismiss.bind();
        await nextTick();
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            visible.value = true;
          });
        });
      } else {
        bgDismiss.unbind();
        visible.value = false;
        closing.value = false;
        mounted.value = false;
        bodyDialog.drop();
      }
    },
  );

  onUnmounted(() => {
    bgDismiss.unbind();
    bodyDialog.drop();
  });

  async function requestClose() {
    if (closing.value || !mounted.value) {
      opts.onRequestClose();
      return;
    }
    visible.value = false;
    closing.value = true;
    bgDismiss.unbind();
    await new Promise((r) => setTimeout(r, CLOSE_MS));
    mounted.value = false;
    closing.value = false;
    // open→false watch also drops; drop here if parent delays clearing `open`.
    bodyDialog.drop();
    opts.onRequestClose();
  }

  return {
    dialogRef,
    mounted,
    visible,
    closing,
    requestClose,
  };
}
