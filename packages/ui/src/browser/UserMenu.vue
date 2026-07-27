<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { t, useI18n } from '../i18n/index.js';
import { bindOutsideDismiss } from './dismissOutside.js';

const { locale } = useI18n();

const props = defineProps<{
  open: boolean;
  theme: 'light' | 'dark';
  dualPane: boolean;
  displayName: string;
  hostLine: string;
  canLogout: boolean;
  /** Anchor button for positioning. */
  anchorEl: HTMLElement | null;
}>();

const emit = defineEmits<{
  close: [];
  toggleTheme: [];
  setDualPane: [on: boolean];
  openSettings: [];
  logout: [];
}>();

const menuRef = ref<HTMLElement | null>(null);
const pos = ref({ top: 0, left: 0 });
let unbindOutside: (() => void) | null = null;

function place() {
  const btn = props.anchorEl;
  const menu = menuRef.value;
  if (!btn || !menu) return;
  const rect = btn.getBoundingClientRect();
  const mw = menu.offsetWidth || 300;
  const left = Math.max(8, Math.min(rect.right - mw, window.innerWidth - mw - 8));
  const top = Math.min(rect.bottom + 8, window.innerHeight - (menu.offsetHeight || 200) - 8);
  pos.value = { top, left };
}

watch(
  () => props.open,
  async (open) => {
    unbindOutside?.();
    unbindOutside = null;
    if (!open) {
      document.body.classList.remove('menu');
      return;
    }
    document.body.classList.add('menu');
    await Promise.resolve();
    place();
    unbindOutside = bindOutsideDismiss(
      (target) => {
        const el = target as Node | null;
        return !!(
          (menuRef.value && el && menuRef.value.contains(el)) ||
          (props.anchorEl && el && props.anchorEl.contains(el))
        );
      },
      () => emit('close'),
    );
  },
);

onMounted(() => {
  window.addEventListener('resize', place);
  window.addEventListener('keydown', onKey);
});

onUnmounted(() => {
  unbindOutside?.();
  unbindOutside = null;
  window.removeEventListener('resize', place);
  window.removeEventListener('keydown', onKey);
  document.body.classList.remove('menu');
});

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open) {
    e.preventDefault();
    emit('close');
  }
}

function onSettings() {
  emit('openSettings');
  emit('close');
}

function onLogout() {
  emit('logout');
  emit('close');
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      ref="menuRef"
      class="inline-menu open user-menu wd-user-menu"
      role="menu"
      :data-i18n="locale"
      :style="{
        position: 'fixed',
        top: `${pos.top}px`,
        left: `${pos.left}px`,
        zIndex: 4200,
        transformOrigin: 'top right',
      }"
      @mousedown.stop
    >
      <div class="wd-user-menu-header">
        <span class="wd-user-menu-avatar" data-icon="user" aria-hidden="true" />
        <div class="wd-user-menu-identity">
          <div class="wd-user-menu-name">{{ displayName }}</div>
          <div v-if="hostLine" class="wd-user-menu-host">{{ hostLine }}</div>
        </div>
      </div>

      <div class="wd-user-menu-section" role="none">
        <div class="wd-user-menu-section-label">{{ t('Quick settings') }}</div>
        <label class="wd-user-menu-toggle">
          <span class="wd-user-menu-toggle-text">
            <strong>{{ t('Dark theme') }}</strong>
            <span>{{ t('Light or dark interface') }}</span>
          </span>
          <input
            type="checkbox"
            :checked="theme === 'dark'"
            @change="emit('toggleTheme')"
          />
        </label>
        <label class="wd-user-menu-toggle">
          <span class="wd-user-menu-toggle-text">
            <strong>{{ t('Dual pane') }}</strong>
            <span>{{ t('Two folders side by side. Each pane can use a different server; drag between them to copy.') }}</span>
          </span>
          <input
            type="checkbox"
            :checked="dualPane"
            @change="emit('setDualPane', ($event.target as HTMLInputElement).checked)"
          />
        </label>
      </div>

      <ul class="wd-user-menu-actions">
        <li
          data-icon="settings"
          role="menuitem"
          tabindex="0"
          @click="onSettings"
          @keydown.enter.prevent="onSettings"
        >
          {{ t('Settings') }}
        </li>
        <li
          v-if="canLogout"
          class="menu-separator"
          role="separator"
        />
        <li
          v-if="canLogout"
          data-icon="logout"
          role="menuitem"
          tabindex="0"
          @click="onLogout"
          @keydown.enter.prevent="onLogout"
        >
          {{ t('Logout') }}
        </li>
      </ul>
    </div>
  </Teleport>
</template>
