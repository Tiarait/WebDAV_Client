<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import {
  SERVER_COLOR_PALETTE,
  nextFreeServerColor,
  type ServerColor,
} from '../composables/serverColors.js';
import { t, useI18n } from '../i18n/index.js';

/**
 * Connect / add / edit server form.
 *
 * Two host surfaces in Shell.vue (keep both in sync when changing UX):
 * - WelcomeHome — empty-state hub in `.connect-slot` (no session)
 * - `overlay` — modal via `.connect-panel-overlay` (Add server + / Edit server)
 */
const { locale } = useI18n();

const props = defineProps<{
  presetUrl: string;
  presetUser?: string;
  presetLabel?: string;
  presetColor?: ServerColor | null;
  /** Colors already used by other servers (current edit id excluded by caller). */
  takenColors?: ServerColor[];
  busy: boolean;
  error: string | null;
  heading?: string;
  /** Show Cancel (add/edit overlay while a session may already be open). */
  cancellable?: boolean;
  /** Primary button label — defaults to Connect. */
  submitLabel?: string;
  /** Keep empty password field as “unchanged” hint when editing. */
  passwordPlaceholder?: string;
  /** Locked embed / builtin host — URL is fixed by config. */
  hideUrl?: boolean;
  /**
   * Which Shell host mounts this form — documentation + `data-connect-surface`.
   * @see Shell.vue CONNECT DIALOG A / B
   */
  surface: 'empty-state' | 'overlay';
}>();

const emit = defineEmits<{
  connect: [
    payload: {
      url: string;
      username: string;
      password: string;
      label: string;
      color: ServerColor;
      /** Always auto — capability is probed on connect. */
      kind: 'auto';
    },
  ];
  cancel: [];
}>();

const url = ref(props.presetUrl);
const username = ref(props.presetUser ?? '');
const password = ref('');
const label = ref(props.presetLabel ?? '');
const color = ref<ServerColor>(
  props.presetColor || nextFreeServerColor(props.takenColors || []),
);
const showPass = ref(false);
const urlRef = ref<HTMLInputElement | null>(null);
const userRef = ref<HTMLInputElement | null>(null);

const taken = computed(() => new Set(props.takenColors || []));

watch(
  () =>
    [
      props.presetUrl,
      props.presetUser,
      props.presetLabel,
      props.presetColor,
      props.takenColors,
    ] as const,
  ([u, user, lab, col, takenList]) => {
    url.value = u;
    username.value = user ?? '';
    label.value = lab ?? '';
    const free = nextFreeServerColor(takenList || []);
    color.value =
      col && !((takenList || []) as ServerColor[]).includes(col) ? col : free;
  },
);

onMounted(() => {
  if (props.hideUrl) userRef.value?.focus();
  else urlRef.value?.focus();
});

function pickColor(id: ServerColor) {
  if (taken.value.has(id) && id !== props.presetColor) return;
  color.value = id;
}

function onSubmit(e: Event) {
  e.preventDefault();
  emit('connect', {
    url: url.value.trim(),
    username: username.value.trim(),
    password: password.value,
    label: label.value.trim(),
    color: color.value,
    kind: 'auto',
  });
}

/** Settle enter/nudge so removing animation classes doesn’t re-fire connect-form-in (blink). */
function onCardAnimationEnd(e: AnimationEvent) {
  if (e.target !== e.currentTarget) return;
  const el = e.currentTarget as HTMLElement;
  if (e.animationName === 'connect-form-in') {
    el.classList.remove('connect-enter');
    el.classList.add('connect-ready');
  } else if (e.animationName === 'connect-nudge-shake') {
    el.classList.remove('connect-nudge', 'connect-enter');
    el.classList.add('connect-ready');
  }
}
</script>

<template>
  <form
    id="wd-connect-form"
    class="wd-dialog connect-dialog-card connect-required"
    :data-i18n="locale"
    :data-connect-surface="surface"
    novalidate
    @submit="onSubmit"
    @animationend="onCardAnimationEnd"
  >
    <header class="dlg-header">
      <div class="dlg-header-title">
        <span class="dlg-icon icon lg" data-icon="server-add" aria-hidden="true" />
        <h3>{{ t(heading || 'Connect to WebDAV') }}</h3>
      </div>
    </header>
    <div class="dlg-body">
      <label class="connect-field">
        <span>{{ t('Server name') }}</span>
        <input
          v-model="label"
          type="text"
          name="label"
          :placeholder="t('Optional')"
          autocomplete="off"
        />
      </label>
      <div class="connect-field connect-field-color">
        <span>{{ t('Color') }}</span>
        <div class="connect-color-swatches" role="listbox" :aria-label="t('Color')">
          <button
            v-for="sw in SERVER_COLOR_PALETTE"
            :key="sw.id"
            type="button"
            class="connect-color-swatch"
            role="option"
            :class="{
              active: color === sw.id,
              taken: taken.has(sw.id) && sw.id !== presetColor,
            }"
            :style="{ '--swatch': sw.hex }"
            :aria-selected="color === sw.id"
            :aria-label="t(sw.labelKey)"
            :disabled="taken.has(sw.id) && sw.id !== presetColor"
            :title="
              taken.has(sw.id) && sw.id !== presetColor
                ? t('Color in use')
                : t(sw.labelKey)
            "
            @click="pickColor(sw.id)"
          />
        </div>
      </div>
      <label v-if="!hideUrl" class="connect-field">
        <span>{{ t('ConnectServerUrl') }}</span>
        <input
          ref="urlRef"
          v-model="url"
          type="url"
          id="wd-connect-url"
          name="url"
          required
          placeholder="https://example.com/webdav/"
          autocomplete="url"
        />
      </label>
      <label class="connect-field">
        <span>{{ t('ConnectUser') }}</span>
        <input
          ref="userRef"
          v-model="username"
          type="text"
          id="wd-connect-user"
          name="user"
          :placeholder="t('anonymous')"
          autocomplete="username"
        />
      </label>
      <label class="connect-field connect-field-password">
        <span>{{ t('ConnectPassword') }}</span>
        <span class="connect-password-wrap">
          <input
            v-model="password"
            :type="showPass ? 'text' : 'password'"
            id="wd-connect-password"
            name="password"
            autocomplete="current-password"
            :placeholder="passwordPlaceholder || ''"
          />
          <button
            type="button"
            class="connect-password-toggle preview-header-btn"
            :aria-label="showPass ? t('Hide password') : t('Show password')"
            :aria-pressed="showPass"
            @click="showPass = !showPass"
          >
            <span
              class="icon sm"
              :data-icon="showPass ? 'eye-off' : 'eye'"
              aria-hidden="true"
            />
          </button>
        </span>
      </label>
      <div class="connect-error" role="alert" :hidden="!error">
        <strong class="connect-error-title">{{ error }}</strong>
      </div>
    </div>
    <div class="dlg-actions">
      <button
        v-if="cancellable"
        type="button"
        class="dlg-btn dlg-btn-secondary connect-cancel"
        :disabled="busy"
        @click="emit('cancel')"
      >
        {{ t('Cancel') }}
      </button>
      <button
        type="submit"
        class="dlg-btn dlg-btn-primary connect-submit"
        :class="{ 'connect-busy': busy }"
        :disabled="busy"
      >
        <span class="connect-submit-label" :hidden="busy">{{
          t(submitLabel || 'Connect')
        }}</span>
        <span class="connect-submit-spinner" :hidden="!busy" aria-hidden="true" />
      </button>
    </div>
  </form>
</template>
