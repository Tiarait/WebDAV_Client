<script setup lang="ts">
import { computed, inject, onMounted, ref } from 'vue';
import type { ServerRecord } from '../composables/useServersRegistry.js';
import { hostLabel } from '../composables/useServersRegistry.js';
import { serverColorHex } from '../composables/serverColors.js';
import { brandingKey, openAboutKey } from '../composables/brandingKey.js';
import { t, useI18n } from '../i18n/index.js';
import WelcomeOrbitArt from './WelcomeOrbitArt.vue';

const props = defineProps<{
  servers: ServerRecord[];
  busy: boolean;
  activeServerId?: string | null;
  /** False on locked embeds without a DAV reverse proxy. */
  canAddServer?: boolean;
}>();

const emit = defineEmits<{
  addServer: [];
  activateServer: [id: string];
  editServer: [id: string];
}>();

const { locale } = useI18n();
const brand = inject(brandingKey, null);
const openAbout = inject(openAboutKey, null);
const entered = ref(false);

onMounted(() => {
  requestAnimationFrame(() => {
    entered.value = true;
  });
});

const hasServers = computed(() => props.servers.length > 0);
const allowAddServer = computed(() => props.canAddServer !== false);
const showHowItWorks = computed(
  () => !hasServers.value && !!(openAbout || brand?.repoUrl),
);
const showCta = computed(() => allowAddServer.value || showHowItWorks.value);

const title = computed(() =>
  hasServers.value ? t('Choose a server') : t('No WebDAV servers yet'),
);

const subtitle = computed(() =>
  hasServers.value
    ? allowAddServer.value
      ? t('None of your servers are connected. Pick one to reconnect, or add another.')
      : t('None of your servers are connected. Pick one to reconnect.')
    : t(
        'Add your first WebDAV server to start browsing and managing your files securely and efficiently.',
      ),
);

const features = computed(() => [
  {
    key: 'access',
    icon: 'globe' as const,
    tone: 'teal',
    title: t('Centralized access'),
    body: t('Connect to your WebDAV servers in one place.'),
  },
  {
    key: 'secure',
    icon: 'shield' as const,
    tone: 'violet',
    title: t('Secure & private'),
    body: t('Credentials stay on this device; traffic goes to your server.'),
  },
  {
    key: 'files',
    icon: 'folder' as const,
    tone: 'rose',
    title: t('Organized & efficient'),
    body: t('Browse, preview, and manage files across servers.'),
  },
]);

function onHowItWorks() {
  if (openAbout) {
    openAbout();
    return;
  }
  if (brand?.repoUrl) void brand.openExternal(brand.repoUrl);
}
</script>

<template>
  <section
    class="welcome-hub connect-required"
    :class="{ 'is-entered': entered, 'has-servers': hasServers }"
    :data-i18n="locale"
    data-connect-surface="empty-state"
    :aria-busy="busy"
  >
    <div class="welcome-hub-inner">
      <div class="welcome-hub-hero" aria-hidden="true">
        <WelcomeOrbitArt />
      </div>

      <header class="welcome-hub-copy">
        <h1 class="welcome-hub-title">{{ title }}</h1>
        <p class="welcome-hub-sub">{{ subtitle }}</p>
      </header>

      <ul
        v-if="!hasServers"
        class="welcome-hub-features"
        :aria-label="t('Features')"
      >
        <li
          v-for="f in features"
          :key="f.key"
          class="welcome-hub-feature"
          :data-tone="f.tone"
        >
          <span class="welcome-hub-feature-icon" aria-hidden="true">
            <span class="icon" :data-icon="f.icon" />
          </span>
          <div class="welcome-hub-feature-text">
            <strong>{{ f.title }}</strong>
            <span>{{ f.body }}</span>
          </div>
        </li>
      </ul>

      <ul
        v-else
        class="welcome-hub-servers"
        :aria-label="t('Servers')"
      >
        <li v-for="s in servers" :key="s.id" class="welcome-hub-server-row">
          <button
            type="button"
            class="welcome-hub-server"
            :class="{
              preferred: s.id === activeServerId,
              busy: busy && s.id === activeServerId,
            }"
            :disabled="busy"
            :title="s.url"
            @click="emit('activateServer', s.id)"
          >
            <span
              class="welcome-hub-server-mark"
              :style="{
                '--server-color': serverColorHex(s.color) || undefined,
              }"
            >
              <span class="icon" data-icon="server" aria-hidden="true" />
            </span>
            <span class="welcome-hub-server-text">
              <span class="welcome-hub-server-label">{{ s.label }}</span>
              <span class="welcome-hub-server-host">{{
                hostLabel(s.url)
              }}</span>
            </span>
            <span class="welcome-hub-server-go">{{ t('Connect') }}</span>
          </button>
          <button
            type="button"
            class="welcome-hub-server-edit"
            :disabled="busy"
            :aria-label="t('Settings')"
            :title="t('Settings')"
            @click="emit('editServer', s.id)"
          >
            <span class="icon sm" data-icon="settings" aria-hidden="true" />
          </button>
        </li>
      </ul>

      <div v-if="showCta" class="welcome-hub-cta">
        <div
          v-if="allowAddServer"
          class="welcome-hub-divider"
          role="presentation"
        >
          <span>{{ t('Get started') }}</span>
        </div>

        <div class="welcome-hub-actions">
          <button
            v-if="allowAddServer"
            type="button"
            class="welcome-hub-primary"
            :class="{ busy: busy && !hasServers }"
            :disabled="busy"
            @click="emit('addServer')"
          >
            <span class="icon sm" data-icon="server-add" aria-hidden="true" />
            {{ t('Add server') }}
          </button>
          <button
            v-if="showHowItWorks"
            type="button"
            class="welcome-hub-secondary"
            :disabled="busy"
            @click="onHowItWorks"
          >
            {{ t('How it works?') }}
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
