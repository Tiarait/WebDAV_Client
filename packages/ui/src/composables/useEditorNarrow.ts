import { onMounted, onUnmounted, ref } from 'vue';

/** Narrow / touch layout for the text editor (toolbar, no split, larger targets). */
export function useEditorNarrow(breakpointPx = 720) {
  const narrow = ref(false);
  const coarse = ref(false);

  let widthMq: MediaQueryList | null = null;
  let coarseMq: MediaQueryList | null = null;

  function sync() {
    narrow.value = !!widthMq?.matches;
    coarse.value = !!coarseMq?.matches;
  }

  onMounted(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    widthMq = window.matchMedia(`(max-width: ${breakpointPx}px)`);
    coarseMq = window.matchMedia('(pointer: coarse)');
    sync();
    widthMq.addEventListener('change', sync);
    coarseMq.addEventListener('change', sync);
  });

  onUnmounted(() => {
    widthMq?.removeEventListener('change', sync);
    coarseMq?.removeEventListener('change', sync);
  });

  return { narrow, coarse };
}
