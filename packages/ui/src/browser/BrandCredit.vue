<script setup lang="ts">
import { computed, inject, onMounted, onUnmounted, ref } from 'vue';
import { t, useI18n } from '../i18n/index.js';
import { brandingKey, openAboutKey } from '../composables/brandingKey.js';
import appIconUrl from '../assets/brand/app-icon.png';

withDefaults(
  defineProps<{
    /** rail = settings sidebar; stage = behind connect dialogs (A + B) */
    variant?: 'rail' | 'stage';
  }>(),
  { variant: 'rail' },
);

const { locale } = useI18n();
const brand = inject(brandingKey, null);
const openAbout = inject(openAboutKey, null);

/** Alternate between author mark and app icon. */
const showAppIcon = ref(false);
let flipTimer: ReturnType<typeof setInterval> | null = null;

onMounted(() => {
  flipTimer = setInterval(() => {
    showAppIcon.value = !showAppIcon.value;
  }, 4200);
});

onUnmounted(() => {
  if (flipTimer) clearInterval(flipTimer);
});

const versionLabel = computed(() =>
  brand?.appVersion ? `v${brand.appVersion}` : '',
);

const railTitle = computed(() => {
  if (!brand) return '';
  // Short label for the narrow rail — drop the long product prefix.
  return brand.authorLabel || brand.appName;
});

function onCreditActivate(e: MouseEvent) {
  e.preventDefault();
  if (openAbout) {
    openAbout();
    return;
  }
  if (brand?.authorUrl) void brand.openExternal(brand.authorUrl);
}

async function openMail(e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
  if (!brand?.feedbackEmail) return;
  await brand.openExternal(`mailto:${brand.feedbackEmail}`);
}
</script>

<template>
  <div
    v-if="brand"
    class="wd-brand-credit"
    :class="[`wd-brand-credit--${variant}`, { 'is-icon': showAppIcon }]"
    :data-i18n="locale"
  >
    <template v-if="variant === 'rail'">
      <button
        type="button"
        class="wd-brand-credit-mark"
        :title="t('About')"
        :aria-label="t('About %s', brand.appName)"
        @click="onCreditActivate"
      >
        <span class="wd-brand-credit-mark-faces" aria-hidden="true">
          <span class="wd-brand-credit-mark-face wd-brand-credit-mark-letter">T</span>
          <img
            class="wd-brand-credit-mark-face wd-brand-credit-mark-icon"
            :src="appIconUrl"
            alt=""
            width="36"
            height="36"
            decoding="async"
          />
        </span>
      </button>
      <div class="wd-brand-credit-rail-text">
        <button
          type="button"
          class="wd-brand-credit-link wd-brand-credit-rail-name"
          @click="onCreditActivate"
        >{{ railTitle }}</button>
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
      <button
        type="button"
        class="wd-brand-credit-stage-line"
        :aria-label="t('About %s', brand.appName)"
        @click="onCreditActivate"
      >
        <span class="wd-brand-credit-stage-faces" aria-hidden="true">
          <img
            class="wd-brand-credit-stage-icon"
            :class="{ active: showAppIcon }"
            :src="appIconUrl"
            alt=""
            width="18"
            height="18"
            decoding="async"
          />
        </span>
        <template v-if="versionLabel"
          ><span class="wd-brand-credit-stage-ver">{{ versionLabel }}</span
          ><span class="wd-brand-credit-stage-dot" aria-hidden="true">·</span></template
        >
        <span class="wd-brand-credit-link">{{ brand.authorLabel }}</span>
      </button>
    </template>
  </div>
</template>
