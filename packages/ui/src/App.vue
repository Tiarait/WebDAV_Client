<script setup lang="ts">
import type { Platform } from '@webdav-client/platform-api';
import {
  DEFAULT_APP_NAME,
  DEFAULT_AUTHOR_LABEL,
  DEFAULT_AUTHOR_URL,
  DEFAULT_FEEDBACK_EMAIL,
  DEFAULT_REPO_URL,
} from '@webdav-client/platform-api';
import { provide, ref } from 'vue';
import AboutDialog from './browser/AboutDialog.vue';
import Shell from './browser/Shell.vue';
import { browserAppKey } from './browser/browserAppKey.js';
import { useBrowserApp } from './composables/useBrowserApp.js';
import { brandingKey, openAboutKey } from './composables/brandingKey.js';
import { platformKey } from './composables/platformKey.js';
import { itemTagsKey, pinsKey } from './composables/metaKeys.js';
import { promotePathnameToHash } from './composables/locationHash.js';

const props = defineProps<{ platform: Platform }>();

// SPA fallback may leave a DAV path in the address bar (`/webdav/Download/1`).
// Promote to `#/path` under the DAV mount before session boot.
promotePathnameToHash({
  davBaseUrl: props.platform.config.davBaseUrl,
  uiBase: props.platform.config.uiBase,
});

const app = useBrowserApp(props.platform);
const aboutOpen = ref(false);

provide(browserAppKey, app);
provide(pinsKey, app.pins);
provide(itemTagsKey, app.itemTags);
provide(platformKey, app.platform);
provide(openAboutKey, () => {
  aboutOpen.value = true;
});
provide(brandingKey, {
  appName: props.platform.config.appName || DEFAULT_APP_NAME,
  appVersion: props.platform.config.appVersion || '',
  authorLabel: props.platform.config.authorLabel || DEFAULT_AUTHOR_LABEL,
  authorUrl: props.platform.config.authorUrl || DEFAULT_AUTHOR_URL,
  feedbackEmail: props.platform.config.feedbackEmail || DEFAULT_FEEDBACK_EMAIL,
  repoUrl: props.platform.config.repoUrl || DEFAULT_REPO_URL,
  openExternal: (url: string) => {
    void props.platform.shell.openExternal(url);
  },
});
</script>

<template>
  <div class="bg" aria-hidden="true" />
  <Shell />
  <AboutDialog :open="aboutOpen" @close="aboutOpen = false" />
</template>
