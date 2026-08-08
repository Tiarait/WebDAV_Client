<script setup lang="ts">
import { nextTick, onUnmounted, ref, watch } from 'vue';
import type { ConfirmRequest } from '../dialogs/types.js';
import { createBodyDialogHold } from '../dialogs/bodyDialogClass.js';
import { t, useI18n } from '../i18n/index.js';

const { locale } = useI18n();

const props = defineProps<{
  open: boolean;
  request: ConfirmRequest | null;
}>();

const emit = defineEmits<{
  cancel: [];
  confirm: [];
}>();

const dlgRef = ref<HTMLDialogElement | null>(null);
const bodyDialog = createBodyDialogHold();

watch(
  () => props.open,
  async (open) => {
    await nextTick();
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
        console.error('[ConfirmDialog] showModal failed', err);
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
      aria-labelledby="dlg-confirm-title"
      @submit.prevent="emit('confirm')"
    >
      <header class="dlg-header">
        <div class="dlg-header-title">
          <span
            v-if="request.icon"
            class="dlg-icon icon lg"
            :data-icon="request.icon"
            aria-hidden="true"
          />
          <h3 id="dlg-confirm-title">{{ request.title || t('Confirm') }}</h3>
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
        <button type="button" class="dlg-btn dlg-btn-secondary cancel" @click="emit('cancel')">
          {{ request.cancelLabel || t('Cancel') }}
        </button>
        <button
          type="submit"
          class="dlg-btn dlg-btn-primary ok"
          :class="{ 'dlg-btn-danger': request.danger }"
        >
          {{ request.okLabel || t('OK') }}
        </button>
      </div>
    </form>
  </dialog>
</template>
