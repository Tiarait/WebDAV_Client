<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { App } from '@webdav-client/ui';
import '../../../packages/ui/src/styles.css';
import {
  createWebPlatform,
  loadAppConfig,
  mergeAppConfig,
} from '@webdav-client/platform-web';
import type { Platform } from '@webdav-client/platform-api';
import { version as appVersion } from '../package.json';

const platform = ref<Platform | null>(null);

onMounted(async () => {
  const base = import.meta.env.BASE_URL || '/';
  const configUrl = new URL('config.json', window.location.origin + base).href;
  const fileConfig = await loadAppConfig(configUrl);
  const config = mergeAppConfig({
    useDavProxy: false,
    uiBase: fileConfig.uiBase || base,
    ...fileConfig,
  });
  platform.value = createWebPlatform({
    config: {
      ...config,
      appVersion: config.appVersion || appVersion,
    },
  });
});
</script>

<template>
  <App v-if="platform" :platform="platform" />
</template>
