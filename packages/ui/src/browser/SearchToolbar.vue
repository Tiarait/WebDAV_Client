<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import { t, useI18n } from '../i18n/index.js';

const { locale } = useI18n();

const props = defineProps<{
  query: string;
  scope: 'current' | 'all';
  searching: boolean;
}>();

const emit = defineEmits<{
  'update:query': [value: string];
  toggleScope: [];
  stop: [];
  cancel: [];
}>();

const inputRef = ref<HTMLInputElement | null>(null);

watch(
  () => props.query,
  async () => {
    await nextTick();
    // focus when bar mounts / stays
  },
);

function focus() {
  inputRef.value?.focus();
}

defineExpose({ focus });
</script>

<template>
  <div class="wd-toolbar-search" :data-i18n="locale" :class="{ 'is-searching': searching }">
    <button
      type="button"
      class="tb-btn search-cancel"
      data-icon="search-dismiss"
      :aria-label="t('Cancel search')"
      :title="t('Cancel search')"
      @click="emit('cancel')"
    />
    <div class="search-input-wrap" :class="{ 'is-searching': searching }">
      <input
        ref="inputRef"
        class="search-input"
        type="text"
        autocomplete="off"
        spellcheck="false"
        enterkeyhint="search"
        :aria-label="t('Search')"
        :placeholder="t('Search files and folders…')"
        :value="query"
        @input="emit('update:query', ($event.target as HTMLInputElement).value)"
      />
      <button
        type="button"
        class="tb-btn search-clear"
        data-icon="close"
        :aria-label="t('Clear')"
        :title="t('Clear')"
        :hidden="!query"
        @click="emit('update:query', ''); inputRef?.focus()"
      />
      <div class="search-progress-bar" :hidden="!searching" aria-hidden="true">
        <span />
      </div>
    </div>
    <button
      type="button"
      class="tb-btn search-scope"
      :class="{ 'is-global': scope === 'all' }"
      :data-icon="scope === 'all' ? 'search-everywhere' : 'search-here'"
      :aria-label="scope === 'all' ? t('Search everywhere') : t('Search in this folder')"
      :title="scope === 'all' ? t('Search everywhere') : t('Search in this folder')"
      :hidden="searching"
      @click="emit('toggleScope')"
    />
    <button
      type="button"
      class="tb-btn search-stop"
      data-icon="search-stop"
      :aria-label="t('Stop')"
      :title="t('Stop')"
      :disabled="!searching"
      @click="emit('stop')"
    />
  </div>
</template>
