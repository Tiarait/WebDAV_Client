<script setup lang="ts">
import { computed, inject } from 'vue';
import { t, useI18n } from '../i18n/index.js';
import { brandingKey } from '../composables/brandingKey.js';

withDefaults(
  defineProps<{
    /** rail = settings sidebar; stage = behind connect dialogs (A + B) */
    variant?: 'rail' | 'stage';
  }>(),
  { variant: 'rail' },
);

const { locale } = useI18n();
const brand = inject(brandingKey, null);

const versionLabel = computed(() =>
  brand?.appVersion ? `v${brand.appVersion}` : '',
);

const railTitle = computed(() => {
  if (!brand) return '';
  // Short label for the narrow rail — drop the long product prefix.
  return brand.authorLabel || brand.appName;
});

async function openSite(e: MouseEvent) {
  e.preventDefault();
  if (!brand?.authorUrl) return;
  await brand.openExternal(brand.authorUrl);
}

async function openMail(e: MouseEvent) {
  e.preventDefault();
  if (!brand?.feedbackEmail) return;
  await brand.openExternal(`mailto:${brand.feedbackEmail}`);
}
</script>

<template>
  <div
    v-if="brand"
    class="wd-brand-credit"
    :class="`wd-brand-credit--${variant}`"
    :data-i18n="locale"
  >
    <template v-if="variant === 'rail'">
      <a
        class="wd-brand-credit-mark"
        :href="brand.authorUrl"
        target="_blank"
        rel="noopener noreferrer"
        :title="brand.appName"
        :aria-label="brand.appName"
        @click="openSite"
      >
        <span class="wd-brand-credit-mark-letter" aria-hidden="true">T</span>
      </a>
      <div class="wd-brand-credit-rail-text">
        <a
          class="wd-brand-credit-link wd-brand-credit-rail-name"
          :href="brand.authorUrl"
          target="_blank"
          rel="noopener noreferrer"
          @click="openSite"
        >{{ railTitle }}</a>
        <span v-if="versionLabel" class="wd-brand-credit-rail-meta">{{
          versionLabel
        }}</span>
        <a
          class="wd-brand-credit-link wd-brand-credit-rail-mail"
          :href="`mailto:${brand.feedbackEmail}`"
          :title="t('Feedback')"
          @click="openMail"
        >{{ brand.feedbackEmail }}</a>
      </div>
    </template>
    <template v-else>
      <!-- Lives on .connect-stage, behind/under the card — not inside the form -->
      <span class="wd-brand-credit-stage-line">
        <template v-if="versionLabel"
          ><span class="wd-brand-credit-stage-ver">{{ versionLabel }}</span
          ><span class="wd-brand-credit-stage-dot" aria-hidden="true">·</span></template
        >
        <a
          class="wd-brand-credit-link"
          :href="brand.authorUrl"
          target="_blank"
          rel="noopener noreferrer"
          @click="openSite"
        >{{ brand.authorLabel }}</a>
      </span>
    </template>
  </div>
</template>
