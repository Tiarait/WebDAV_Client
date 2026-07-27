import { nextTick, onUnmounted, ref, watch, type Ref } from 'vue';

const CLOSE_MS = 320;

/**
 * Pred sheet open/close: mount → double-rAF add `*-visible`, close → `*-closing` then emit.
 * Outside close: click on `.bg` (blurred backdrop), same as pred move/info/preview sheets.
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

  function readOpen(): boolean {
    return typeof opts.open === 'function' ? opts.open() : opts.open.value;
  }

  function onBgClick() {
    if (!readOpen() || !mounted.value || closing.value) return;
    void requestClose();
  }

  function bindBg(on: boolean) {
    const bg = document.querySelector('.bg');
    if (!bg) return;
    if (on) bg.addEventListener('click', onBgClick);
    else bg.removeEventListener('click', onBgClick);
  }

  watch(
    () => readOpen(),
    async (isOpen) => {
      if (isOpen) {
        closing.value = false;
        mounted.value = true;
        visible.value = false;
        document.body.classList.add('dialog');
        bindBg(true);
        await nextTick();
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            visible.value = true;
          });
        });
      } else {
        bindBg(false);
        visible.value = false;
        closing.value = false;
        mounted.value = false;
        document.body.classList.remove('dialog');
      }
    },
  );

  onUnmounted(() => {
    bindBg(false);
    document.body.classList.remove('dialog');
  });

  async function requestClose() {
    if (closing.value || !mounted.value) {
      opts.onRequestClose();
      return;
    }
    visible.value = false;
    closing.value = true;
    bindBg(false);
    await new Promise((r) => setTimeout(r, CLOSE_MS));
    mounted.value = false;
    closing.value = false;
    document.body.classList.remove('dialog');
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
