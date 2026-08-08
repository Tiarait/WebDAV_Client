<script setup lang="ts">
import { computed, inject, nextTick, onUnmounted, ref, watch } from 'vue';
import { createBodyDialogHold } from '../dialogs/bodyDialogClass.js';
import { t, useI18n } from '../i18n/index.js';
import { brandingKey } from '../composables/brandingKey.js';
import { createBackdropPressGuard } from './dismissOutside.js';
import appIconUrl from '../assets/brand/app-icon.png';

const { locale } = useI18n();
const brand = inject(brandingKey, null);

const props = defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  close: [];
}>();

const dlgRef = ref<HTMLDialogElement | null>(null);
const bodyDialog = createBodyDialogHold();
const backdropGuard = createBackdropPressGuard();

const versionLabel = computed(() =>
  brand?.appVersion ? `v${brand.appVersion}` : '',
);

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
        console.error('[AboutDialog] showModal failed', err);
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

function onDialogClick(e: MouseEvent) {
  if (!backdropGuard.shouldDismiss(e)) return;
  emit('close');
}

async function openUrl(url: string) {
  if (!brand || !url) return;
  await brand.openExternal(url);
}
</script>

<template>
  <dialog
    ref="dlgRef"
    class="wd-modal wd-about-dialog"
    :data-i18n="locale"
    @pointerdown="backdropGuard.onPointerDown"
    @click="onDialogClick"
    @cancel.prevent="emit('close')"
  >
    <form
      v-if="brand"
      class="wd-dialog wd-about"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dlg-about-title"
      @click.stop
      @submit.prevent
    >
      <header class="wd-about-hero">
        <button
          type="button"
          class="preview-header-btn dlg-close wd-about-close"
          :aria-label="t('Close')"
          @click="emit('close')"
        >
          <span class="icon md" data-icon="close" aria-hidden="true" />
        </button>
        <img
          class="wd-about-icon"
          :src="appIconUrl"
          width="88"
          height="88"
          alt=""
          decoding="async"
        />
        <h3 id="dlg-about-title" class="wd-about-title">{{ brand.appName }}</h3>
        <p v-if="versionLabel" class="wd-about-ver">{{ versionLabel }}</p>
        <p class="wd-about-tagline">{{ t('Open-source WebDAV file browser') }}</p>
      </header>

      <div class="wd-about-links">
        <button
          v-if="brand.authorUrl"
          type="button"
          class="wd-about-link"
          @click="openUrl(brand.authorUrl)"
        >
          <span class="wd-about-link-icon icon md" data-icon="open-file" aria-hidden="true" />
          <span class="wd-about-link-text">
            <strong>{{ brand.authorLabel }}</strong>
            <span>{{ t('Website') }}</span>
          </span>
          <span class="wd-about-link-chevron icon sm" data-icon="chevron-right" aria-hidden="true" />
        </button>

        <button
          v-if="brand.repoUrl"
          type="button"
          class="wd-about-link"
          @click="openUrl(brand.repoUrl)"
        >
          <span class="wd-about-link-icon icon md" data-icon="code" aria-hidden="true" />
          <span class="wd-about-link-text">
            <strong>{{ t('Source code') }}</strong>
            <span>GitHub</span>
          </span>
          <span class="wd-about-link-chevron icon sm" data-icon="chevron-right" aria-hidden="true" />
        </button>

        <button
          v-if="brand.feedbackEmail"
          type="button"
          class="wd-about-link"
          @click="openUrl(`mailto:${brand.feedbackEmail}`)"
        >
          <span class="wd-about-link-icon icon md" data-icon="edit" aria-hidden="true" />
          <span class="wd-about-link-text">
            <strong>{{ t('Support') }}</strong>
            <span>{{ brand.feedbackEmail }}</span>
          </span>
          <span class="wd-about-link-chevron icon sm" data-icon="chevron-right" aria-hidden="true" />
        </button>
      </div>

      <p class="wd-about-foot">
        {{ t('Questions, bugs, and ideas — write to support or open an issue on GitHub.') }}
      </p>
    </form>
  </dialog>
</template>
