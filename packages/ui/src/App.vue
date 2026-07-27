<script setup lang="ts">
import type { Platform } from '@webdav-client/platform-api';
import {
  DEFAULT_APP_NAME,
  DEFAULT_AUTHOR_LABEL,
  DEFAULT_AUTHOR_URL,
  DEFAULT_FEEDBACK_EMAIL,
} from '@webdav-client/platform-api';
import { provide } from 'vue';
import Shell from './browser/Shell.vue';
import { browserAppKey } from './browser/browserAppKey.js';
import { useBrowserApp } from './composables/useBrowserApp.js';
import { brandingKey } from './composables/brandingKey.js';
import { platformKey } from './composables/platformKey.js';
import { itemTagsKey, pinsKey } from './composables/metaKeys.js';

const props = defineProps<{ platform: Platform }>();

const app = useBrowserApp(props.platform);

provide(browserAppKey, app);
provide(pinsKey, app.pins);
provide(itemTagsKey, app.itemTags);
provide(platformKey, app.platform);
provide(brandingKey, {
  appName: props.platform.config.appName || DEFAULT_APP_NAME,
  appVersion: props.platform.config.appVersion || '',
  authorLabel: props.platform.config.authorLabel || DEFAULT_AUTHOR_LABEL,
  authorUrl: props.platform.config.authorUrl || DEFAULT_AUTHOR_URL,
  feedbackEmail: props.platform.config.feedbackEmail || DEFAULT_FEEDBACK_EMAIL,
  openExternal: (url: string) => {
    void props.platform.shell.openExternal(url);
  },
});
</script>

<template>
  <div class="bg" aria-hidden="true" />
  <Shell />
</template>
