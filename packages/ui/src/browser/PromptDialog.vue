<script setup lang="ts">
import { nextTick, onUnmounted, ref, watch } from 'vue';
import type { PromptRequest } from '../dialogs/types.js';
import { createBodyDialogHold } from '../dialogs/bodyDialogClass.js';
import { t, useI18n } from '../i18n/index.js';

const { locale } = useI18n();

const props = defineProps<{
  open: boolean;
  request: PromptRequest | null;
}>();

const emit = defineEmits<{
  cancel: [];
  submit: [value: string];
}>();

const dlgRef = ref<HTMLDialogElement | null>(null);
const bodyDialog = createBodyDialogHold();
const inputRef = ref<HTMLInputElement | null>(null);
const value = ref('');

watch(
  () => props.open,
  async (open) => {
    if (open && props.request) {
      value.value = props.request.defaultValue ?? '';
    }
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
        console.error('[PromptDialog] showModal failed', err);
      }
      await nextTick();
      inputRef.value?.focus();
      inputRef.value?.select();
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

function onSubmit() {
  emit('submit', value.value);
}

function onCancel() {
  emit('cancel');
}
</script>

<template>
  <dialog
    ref="dlgRef"
    class="wd-modal"
    :data-i18n="locale"
    @cancel.prevent="onCancel"
  >
    <form
      v-if="request"
      class="wd-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dlg-title"
      @submit.prevent="onSubmit"
    >
      <header class="dlg-header">
        <div class="dlg-header-title">
          <span
            v-if="request.icon"
            class="dlg-icon icon lg"
            :data-icon="request.icon"
            aria-hidden="true"
          />
          <h3 id="dlg-title">{{ request.title }}</h3>
        </div>
        <button
          type="button"
          class="preview-header-btn dlg-close"
          :aria-label="t('Close')"
          @click="onCancel"
        >
          <span class="icon md" data-icon="close" aria-hidden="true" />
        </button>
      </header>
      <div class="dlg-body">
        <p v-if="request.message">{{ request.message }}</p>
        <label class="connect-field">
          <span class="sr-only">{{ t('Value') }}</span>
          <input ref="inputRef" v-model="value" type="text" required autocomplete="off" />
        </label>
      </div>
      <div class="dlg-actions">
        <button type="button" class="dlg-btn dlg-btn-secondary cancel" @click="onCancel">
          {{ request.cancelLabel || t('Cancel') }}
        </button>
        <button type="submit" class="dlg-btn dlg-btn-primary ok">
          {{ request.okLabel || t('OK') }}
        </button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  border: 0;
}
</style>
