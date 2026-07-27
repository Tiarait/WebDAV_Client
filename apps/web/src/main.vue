<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { App } from '@webdav-client/ui';
import '../../../packages/ui/src/styles.css';
import { createWebPlatform, loadAppConfig } from '@webdav-client/platform-web';
import type { Platform } from '@webdav-client/platform-api';
import { version as appVersion } from '../package.json';

const platform = ref<Platform | null>(null);

onMounted(async () => {
  const base = import.meta.env.BASE_URL || '/';
  const configUrl = new URL('config.json', window.location.origin + base).href;
  const config = await loadAppConfig(configUrl);
  platform.value = createWebPlatform({
    config: {
      useDavProxy: false,
      uiBase: config.uiBase || base,
      ...config,
      appVersion: config.appVersion || appVersion,
    },
  });
});
</script>

<template>
  <App v-if="platform" :platform="platform" />
</template>
