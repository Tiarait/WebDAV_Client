<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { App } from '@webdav-client/ui';
import '../../../packages/ui/src/styles.css';
import { createTauriPlatform } from '@webdav-client/platform-tauri';
import type { Platform } from '@webdav-client/platform-api';
import { version as appVersion } from '../package.json';

const platform = ref<Platform | null>(null);
const bootError = ref<string | null>(null);

onMounted(async () => {
  try {
    platform.value = await createTauriPlatform({
      config: {
        useDavProxy: false,
        appVersion,
      },
    });
  } catch (e) {
    bootError.value = e instanceof Error ? e.message : String(e);
  }
});
</script>

<template>
  <App v-if="platform" :platform="platform" />
  <p v-else-if="bootError" style="padding: 24px; font-family: system-ui">
    Failed to start desktop platform: {{ bootError }}
  </p>
</template>
