<script setup lang="ts">
import { canMethod } from '../dav/capabilities.js';
import { t, useI18n } from '../i18n/index.js';

const { locale } = useI18n();

defineProps<{
  count: number;
  hasFiles: boolean;
}>();

const emit = defineEmits<{
  download: [];
  /** Stage clipboard copy */
  copy: [];
  cut: [];
  move: [];
  delete: [];
  selectAll: [];
  clear: [];
  properties: [];
}>();
</script>

<template>
  <div class="wd-toolbar-select" :data-i18n="locale">
    <div class="sel-actions">
      <button
        v-if="hasFiles"
        type="button"
        class="tb-btn"
        data-icon="download"
        data-action="multi-download"
        :aria-label="t('Download')"
        :title="t('Download')"
        @click="emit('download')"
      />
      <button
        v-if="canMethod('COPY')"
        type="button"
        class="tb-btn"
        data-icon="copy"
        data-action="multi-copy"
        :aria-label="t('Copy')"
        :title="t('Copy')"
        @click="emit('copy')"
      />
      <button
        v-if="canMethod('MOVE')"
        type="button"
        class="tb-btn"
        data-icon="cut"
        data-action="multi-cut"
        :aria-label="t('Cut')"
        :title="t('Cut')"
        @click="emit('cut')"
      />
      <button
        v-if="canMethod('MOVE')"
        type="button"
        class="tb-btn"
        data-icon="move"
        data-action="multi-move"
        :aria-label="t('Move to…')"
        :title="t('Move to…')"
        @click="emit('move')"
      />
      <button
        v-if="canMethod('DELETE')"
        type="button"
        class="tb-btn"
        data-icon="delete"
        data-action="multi-delete"
        :aria-label="t('Delete')"
        :title="t('Delete')"
        @click="emit('delete')"
      />
      <button
        type="button"
        class="tb-btn"
        data-icon="info"
        data-action="multi-properties"
        :aria-label="t('Properties')"
        :title="t('Properties')"
        @click="emit('properties')"
      />
    </div>
    <div class="sel-end">
      <button
        type="button"
        class="tb-btn"
        data-icon="select-all"
        data-action="select-all"
        :aria-label="t('Select all')"
        :title="t('Select all')"
        @click="emit('selectAll')"
      />
      <button
        type="button"
        class="tb-btn"
        data-icon="close"
        data-action="cancel-selection"
        :aria-label="t('Cancel selection')"
        :title="t('Cancel selection')"
        @click="emit('clear')"
      />
    </div>
  </div>
</template>
