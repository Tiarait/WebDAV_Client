<script setup lang="ts">
import { nextTick, onUnmounted, ref, watch } from 'vue';
import {
  localeFlag,
  LOCALES,
  LOCALE_LABELS,
  type Locale,
  t,
  useI18n,
} from '../i18n/index.js';
import { measureMenu, placeAroundAnchor } from './menuPosition.js';

const emit = defineEmits<{
  pick: [lang: Locale];
}>();

const { locale } = useI18n();
const open = ref(false);
const btn = ref<HTMLButtonElement | null>(null);
const menuEl = ref<HTMLElement | null>(null);
const menuPos = ref({ top: 0, left: 0 });

watch(open, async (v) => {
  if (!v || !btn.value) return;
  await nextTick();
  const { width, height } = measureMenu(menuEl.value, 180, 280);
  menuPos.value = placeAroundAnchor(btn.value.getBoundingClientRect(), width, height, {
    align: 'right',
  });
});

function onDoc(e: MouseEvent) {
  if ((e.target as HTMLElement).closest?.('.lang_switch, .lang-menu')) return;
  open.value = false;
}

watch(open, (v) => {
  if (v) document.addEventListener('mousedown', onDoc);
  else document.removeEventListener('mousedown', onDoc);
});

onUnmounted(() => document.removeEventListener('mousedown', onDoc));

function choose(lang: Locale) {
  open.value = false;
  emit('pick', lang);
}
</script>

<template>
  <button
    ref="btn"
    type="button"
    class="lang_switch"
    :aria-label="t('Language')"
    :title="t('Language')"
    @click="open = !open"
  >
    {{ localeFlag(locale) }}
  </button>
  <div
    v-if="open"
    ref="menuEl"
    class="inline-menu open lang-menu"
    :style="{
      position: 'fixed',
      top: `${menuPos.top}px`,
      left: `${menuPos.left}px`,
      minWidth: '180px',
    }"
    role="menu"
    @mousedown.stop
  >
    <ul>
      <li
        v-for="id in LOCALES"
        :key="id"
        :class="{ active: id === locale }"
        @click="choose(id)"
      >
        <span aria-hidden="true">{{ localeFlag(id) }}</span>
        {{ LOCALE_LABELS[id] }}
      </li>
    </ul>
  </div>
</template>
