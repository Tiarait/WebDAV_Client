<script setup lang="ts">
import { inject, nextTick, ref } from 'vue';
import { t, useI18n, type Locale } from '../i18n/index.js';
import { brandingKey } from '../composables/brandingKey.js';
import LangSwitch from './LangSwitch.vue';
import UserMenu from './UserMenu.vue';

const { locale } = useI18n();
const brand = inject(brandingKey, null);

defineProps<{
  title: string;
  subtitle: string;
  /** Dual-pane: show author link instead of listing stats. */
  brandSubtitle?: boolean;
  hamburgerOpen: boolean;
  theme: 'light' | 'dark';
  dualPane: boolean;
  displayName: string;
  hostLine: string;
  canLogout: boolean;
  selectionActive?: boolean;
}>();

const emit = defineEmits<{
  toggleMenu: [];
  toggleTheme: [];
  setDualPane: [on: boolean];
  openSettings: [];
  logout: [];
  pickLang: [lang: Locale];
}>();

const userBtnRef = ref<HTMLButtonElement | null>(null);
const userMenuOpen = ref(false);

async function toggleUserMenu() {
  userMenuOpen.value = !userMenuOpen.value;
  if (userMenuOpen.value) await nextTick();
}

async function openBrand(e: MouseEvent) {
  e.preventDefault();
  if (!brand?.authorUrl) return;
  await brand.openExternal(brand.authorUrl);
}
</script>

<template>
  <div
    class="wd-topbar"
    :class="{ 'selection-active': selectionActive }"
    :data-i18n="locale"
  >
    <button
      type="button"
      class="hamburger"
      :class="{ 'is-open': hamburgerOpen }"
      :aria-label="t('Toggle menu')"
      @click="emit('toggleMenu')"
    >
      <span class="hamburger-inner" />
    </button>
    <div class="topbar-title">
      <h1>
        <span class="title">{{ title }}</span>
      </h1>
      <div class="subtitle">
        <a
          v-if="brandSubtitle && brand"
          class="topbar-brand-link"
          :href="brand.authorUrl"
          target="_blank"
          rel="noopener noreferrer"
          @click="openBrand"
        >{{ brand.authorLabel }}</a>
        <template v-else>{{ subtitle }}</template>
      </div>
    </div>
    <div class="topbar-actions">
      <LangSwitch @pick="emit('pickLang', $event)" />
      <button
        ref="userBtnRef"
        type="button"
        class="topbar-user-btn"
        aria-haspopup="menu"
        :aria-expanded="userMenuOpen"
        :aria-label="t('Account')"
        :title="displayName"
        @click="toggleUserMenu"
      >
        <span class="icon md" data-icon="user" aria-hidden="true" />
      </button>
      <UserMenu
        :open="userMenuOpen"
        :theme="theme"
        :dual-pane="dualPane"
        :display-name="displayName"
        :host-line="hostLine"
        :can-logout="canLogout"
        :anchor-el="userBtnRef"
        @close="userMenuOpen = false"
        @toggle-theme="emit('toggleTheme')"
        @set-dual-pane="emit('setDualPane', $event)"
        @open-settings="emit('openSettings')"
        @logout="emit('logout')"
      />
    </div>
  </div>
</template>
