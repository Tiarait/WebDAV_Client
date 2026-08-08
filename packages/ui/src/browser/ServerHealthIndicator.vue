<script setup lang="ts">
import { useI18n } from '../i18n/index.js';
import type { ServerHealthEntry } from '../composables/useServerHealth.js';

const { locale } = useI18n();

defineProps<{
  visible: boolean;
  entries: ServerHealthEntry[];
}>();

const emit = defineEmits<{
  check: [id: string];
}>();
</script>

<template>
  <Teleport to="body">
    <Transition name="wd-health">
      <div
        v-if="visible && entries.length"
        class="wd-server-health-stack"
        :data-i18n="locale"
        role="status"
        aria-live="polite"
      >
        <button
          v-for="entry in entries"
          :key="entry.id"
          type="button"
          class="wd-server-health"
          :class="[`is-${entry.status}`, { 'is-checking': entry.checking }]"
          :title="entry.title"
          :aria-label="entry.title"
          @click="emit('check', entry.id)"
        >
          <span
            class="wd-server-health-dot-wrap"
            aria-hidden="true"
            :style="
              entry.colorHex
                ? { '--wd-srv-color': entry.colorHex }
                : undefined
            "
          >
            <span class="wd-server-health-dot" />
          </span>
          <span class="wd-server-health-name" aria-hidden="true">{{
            entry.label
          }}</span>
        </button>
      </div>
    </Transition>
  </Teleport>
</template>
