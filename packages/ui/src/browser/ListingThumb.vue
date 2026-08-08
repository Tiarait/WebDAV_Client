<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { DavClient, DavResource } from '@webdav-client/core';
import { fileExtLabel, folderIconId } from '../format.js';
import { fileTypeIconId, fileTypeKind } from '../format/fileTypeIcon.js';
import {
  canListingThumb,
  forgetListingThumb,
  loadListingThumb,
  peekListingThumb,
} from '../listing/thumbLoader.js';
import { platformKey } from '../composables/platformKey.js';
import type { ViewSize } from './viewMode.js';

const props = defineProps<{
  item: DavResource;
  viewSize: ViewSize;
  /** XL always; L when enabled via prefs; S never. */
  enablePreview?: boolean;
  client?: DavClient | null;
  /** Parent-folder “Back” tile. */
  back?: boolean;
  /** Optional tag color (hex) for folder/file icon tint. */
  tagColor?: string | null;
  /** Optional server accent (hex) — tag-browse only, shown as a second corner dot. */
  serverColor?: string | null;
}>();

const platform = inject(platformKey, null);

const rootEl = ref<HTMLElement | null>(null);
const previewUrl = ref<string | null>(null);
const loading = ref(false);
const failed = ref(false);
/** After a direct http(s) thumb fails, retry once via authenticated blob GET. */
const preferBlob = ref(false);

let io: IntersectionObserver | null = null;
let abort: AbortController | null = null;
let visible = false;

const ext = () => fileExtLabel(props.item.name).trim() || 'FILE';
/** Badge label: keep full fallback `FILE`; cap real extensions at 4. */
const shortExt = () => {
  const e = ext();
  if (e === 'FILE') return e;
  return e.length > 4 ? e.slice(0, 4) : e;
};

const typeKind = computed(() => fileTypeKind(props.item.name));
const typeIcon = computed(() => fileTypeIconId(props.item.name));

/** Video placeholder when thumbs are on but no frame was captured. */
const showVideoPoster = computed(
  () =>
    !!props.enablePreview &&
    !props.back &&
    !props.item.isDir &&
    !previewUrl.value &&
    typeKind.value === 'video',
);

/** Real thumb for video/audio — dim + play so it isn’t mistaken for a photo. */
const showMediaPlayBadge = computed(
  () =>
    !!previewUrl.value &&
    (typeKind.value === 'video' || typeKind.value === 'audio'),
);

function stopLoad() {
  abort?.abort();
  abort = null;
  loading.value = false;
}

function isDirectThumbUrl(url: string): boolean {
  return (
    /^https?:/i.test(url) ||
    url.startsWith('/') ||
    /\/webdav-proxy/i.test(url)
  );
}

function onThumbError() {
  const url = previewUrl.value;
  if (
    url &&
    isDirectThumbUrl(url) &&
    !preferBlob.value &&
    props.client
  ) {
    forgetListingThumb(props.item, props.client);
    preferBlob.value = true;
    previewUrl.value = null;
    failed.value = false;
    if (visible && props.enablePreview) void startLoad();
    return;
  }
  previewUrl.value = null;
  failed.value = true;
}

async function startLoad() {
  if (!props.enablePreview || !props.client || props.item.isDir) return;
  if (!canListingThumb(props.item) || failed.value) return;
  if (!preferBlob.value) {
    const cached = peekListingThumb(props.item, props.client);
    if (cached) {
      previewUrl.value = cached;
      return;
    }
  }
  stopLoad();
  const ac = new AbortController();
  abort = ac;
  loading.value = true;
  try {
    const url = await loadListingThumb(props.client, props.item, ac.signal, {
      platform,
      preferBlob: preferBlob.value,
    });
    // stopLoad() / a newer startLoad may have replaced `abort` while we awaited.
    if (abort !== ac || ac.signal.aborted) return;
    previewUrl.value = url;
    if (!url) failed.value = true;
  } finally {
    if (abort === ac) loading.value = false;
  }
}

function onVisibility(entries: IntersectionObserverEntry[]) {
  const entry = entries[0];
  if (!entry) return;
  visible = entry.isIntersecting;
  if (visible && props.enablePreview) void startLoad();
  else stopLoad();
}

function ensureObserver() {
  if (io || !rootEl.value || props.item.isDir || props.back) return;
  if (!canListingThumb(props.item)) return;
  io = new IntersectionObserver(onVisibility, {
    root: null,
    rootMargin: '120px 0px',
    threshold: 0.01,
  });
  io.observe(rootEl.value);
}

function teardownObserver() {
  io?.disconnect();
  io = null;
  visible = false;
}

function syncPreview() {
  stopLoad();
  failed.value = false;
  preferBlob.value = false;
  if (!props.enablePreview) {
    previewUrl.value = null;
    return;
  }
  previewUrl.value = peekListingThumb(props.item, props.client);
  ensureObserver();
  if (visible) void startLoad();
}

onMounted(() => {
  // Track visibility even before XL so switching size can load immediately.
  ensureObserver();
  syncPreview();
});

watch(
  () => props.enablePreview,
  () => syncPreview(),
);

watch(
  () => [props.item.href, props.client] as const,
  () => {
    teardownObserver();
    ensureObserver();
    syncPreview();
  },
);

onBeforeUnmount(() => {
  stopLoad();
  teardownObserver();
});
</script>

<template>
  <div
    ref="rootEl"
    class="thumb listing-thumb"
    :class="{
      'is-dir': back || item.isDir,
      'has-preview': !!previewUrl,
      'is-video-poster': showVideoPoster,
      'is-media-thumb': showMediaPlayBadge,
      'is-loading': loading,
      tagged: !!tagColor && !back,
      'has-tag-dot': (!!tagColor || !!serverColor) && !back,
      [`size-${viewSize}`]: true,
    }"
    :style="
      tagColor && !back
        ? { '--item-tag-color': tagColor }
        : undefined
    "
  >
    <template v-if="previewUrl">
      <img
        class="listing-thumb-img"
        :src="previewUrl"
        alt=""
        draggable="false"
        @error="onThumbError"
      />
      <span
        v-if="showMediaPlayBadge"
        class="listing-media-play-badge"
        aria-hidden="true"
      >
        <span class="listing-video-play" />
      </span>
    </template>
    <span
      v-else-if="showVideoPoster"
      class="listing-video-poster"
      aria-hidden="true"
    >
      <span class="listing-video-play" />
    </span>
    <template v-else>
      <span
        v-if="back || item.isDir"
        class="icon dir"
        :class="{ 'dir-back': back }"
        :data-icon="
          back ? 'folder-up' : folderIconId({ childCount: item.childCount })
        "
      />
      <span
        v-else
        class="file-type"
        :class="ext()"
        :data-kind="typeKind"
        :data-ext="shortExt()"
      >
        <span class="icon file-type-glyph" :data-icon="typeIcon" aria-hidden="true" />
        <b class="file-type-ext">{{ shortExt() }}</b>
      </span>
    </template>
    <span
      v-if="(tagColor || serverColor) && !back"
      class="listing-accent-dots"
      aria-hidden="true"
    >
      <span
        v-if="tagColor"
        class="listing-accent-dot"
        :style="{ background: tagColor }"
      />
      <span
        v-if="serverColor"
        class="listing-accent-dot listing-accent-dot-server"
        :style="{ background: serverColor }"
      />
    </span>
    <span v-if="loading && !previewUrl" class="listing-thumb-spinner" aria-hidden="true" />
  </div>
</template>
