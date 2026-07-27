import { ref } from 'vue';

export type ToastKind = 'info' | 'error' | 'warning' | 'question';

const SHOW_MS = 3200;
/** Keep message painted while `.visible` leave transition runs. */
const LEAVE_MS = 280;

export function useToast() {
  const message = ref<string | null>(null);
  const kind = ref<ToastKind>('info');
  /** Drives enter/leave CSS; cleared after leave so the card can unmount visually. */
  const visible = ref(false);
  /** Bumps on every show — remounts progress bar + invalidates stale timers. */
  const id = ref(0);

  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let leaveTimer: ReturnType<typeof setTimeout> | null = null;
  /** Monotonic token so late timeouts from older shows/hides are ignored. */
  let epoch = 0;

  function clearTimers() {
    if (hideTimer) clearTimeout(hideTimer);
    if (leaveTimer) clearTimeout(leaveTimer);
    hideTimer = null;
    leaveTimer = null;
  }

  function show(text: string, next: ToastKind = 'info') {
    clearTimers();
    const token = ++epoch;
    id.value = token;
    message.value = text;
    kind.value = next;
    visible.value = true;
    hideTimer = setTimeout(() => {
      if (token !== epoch) return;
      hide();
    }, SHOW_MS);
  }

  function error(text: string) {
    show(text, 'error');
  }

  function warning(text: string) {
    show(text, 'warning');
  }

  function question(text: string) {
    show(text, 'question');
  }

  function hide() {
    clearTimers();
    const token = epoch;
    visible.value = false;
    leaveTimer = setTimeout(() => {
      if (token !== epoch) return;
      if (!visible.value) message.value = null;
      leaveTimer = null;
    }, LEAVE_MS);
  }

  return { message, kind, visible, id, show, error, warning, question, hide };
}
