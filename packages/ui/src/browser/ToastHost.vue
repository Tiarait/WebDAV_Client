<script setup lang="ts">
import { computed } from 'vue';
import { t, useI18n } from '../i18n/index.js';
import type { ToastKind } from '../composables/useToast.js';

const props = defineProps<{
  message: string | null;
  kind: ToastKind;
  visible: boolean;
  /** Unique per show() — restarts the countdown bar. */
  toastId: number;
}>();

defineEmits<{ close: [] }>();

const { locale } = useI18n();

const icon = computed(() => {
  switch (props.kind) {
    case 'error':
      return 'toast-error';
    case 'warning':
      return 'warning';
    case 'question':
      return 'question';
    default:
      return 'check';
  }
});
</script>

<template>
  <div
    class="wd-toast"
    :class="[
      `wd-toast-${kind}`,
      { visible },
    ]"
    :data-i18n="locale"
    role="status"
    aria-live="polite"
  >
    <button
      type="button"
      class="wd-toast-close"
      :aria-label="t('Close')"
      :tabindex="visible ? 0 : -1"
      @click.stop="$emit('close')"
    >
      <span class="icon sm" data-icon="close" aria-hidden="true" />
    </button>
    <span
      class="wd-toast-icon icon sm"
      :data-icon="icon"
      aria-hidden="true"
    />
    <span class="wd-toast-text">{{ message }}</span>
    <div class="wd-toast-progress" aria-hidden="true">
      <div
        v-if="visible && message"
        :key="toastId"
        class="wd-toast-progress-bar wd-toast-progress-bar-run"
      />
    </div>
  </div>
</template>

<style scoped>
/* Countdown matches useToast SHOW_MS (3.2s). */
.wd-toast-progress-bar-run {
  width: 100%;
  animation: wd-toast-progress 3.2s linear forwards;
}
@keyframes wd-toast-progress {
  to {
    width: 0%;
  }
}
</style>
