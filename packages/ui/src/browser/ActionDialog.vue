<script setup lang="ts">
import { nextTick, onUnmounted, ref, watch } from 'vue';
import type { ActionRequest } from '../dialogs/types.js';
import { createBodyDialogHold } from '../dialogs/bodyDialogClass.js';
import { t, useI18n } from '../i18n/index.js';

const { locale } = useI18n();

const props = defineProps<{
  open: boolean;
  request: ActionRequest | null;
}>();

const emit = defineEmits<{
  cancel: [];
  pick: [id: string];
}>();

const dlgRef = ref<HTMLDialogElement | null>(null);
const bodyDialog = createBodyDialogHold();

watch(
  () => props.open,
  async (open) => {
    await nextTick();
    // Defer showModal past the current pointer/drop event — sync showModal
    // during drop freezes WKWebView (Tauri) with body.dialog overlay up.
    await new Promise<void>((r) => {
      window.setTimeout(r, 0);
    });
    const el = dlgRef.value;
    if (!el) return;
    if (open) {
      bodyDialog.take();
      try {
        if (!el.open) el.showModal();
      } catch (err) {
        console.error('[ActionDialog] showModal failed', err);
      }
    } else {
      if (el.open) el.close();
      bodyDialog.drop();
    }
  },
);

onUnmounted(() => {
  bodyDialog.drop();
  try {
    dlgRef.value?.close();
  } catch {
    /* ignore */
  }
});
</script>

<template>
  <dialog
    ref="dlgRef"
    class="wd-modal"
    :data-i18n="locale"
    @cancel.prevent="emit('cancel')"
  >
    <form
      v-if="request"
      class="wd-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dlg-action-title"
      @submit.prevent
    >
      <header class="dlg-header">
        <div class="dlg-header-title">
          <span
            v-if="request.icon"
            class="dlg-icon icon lg"
            :data-icon="request.icon"
            aria-hidden="true"
          />
          <h3 id="dlg-action-title">{{ request.title || t('Choose') }}</h3>
        </div>
        <button
          type="button"
          class="preview-header-btn dlg-close"
          :aria-label="t('Close')"
          @click="emit('cancel')"
        >
          <span class="icon md" data-icon="close" aria-hidden="true" />
        </button>
      </header>
      <div class="dlg-body">
        <p>{{ request.message }}</p>
      </div>
      <div class="dlg-actions">
        <button
          v-for="action in request.actions"
          :key="action.id"
          type="button"
          class="dlg-btn"
          :class="action.primary ? 'dlg-btn-primary' : 'dlg-btn-secondary'"
          @click="emit('pick', action.id)"
        >
          {{ action.label }}
        </button>
      </div>
    </form>
  </dialog>
</template>
