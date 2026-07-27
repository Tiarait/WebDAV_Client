import { computed, onUnmounted, ref, toValue, watch, type ComputedRef, type Ref } from 'vue';
import type { DavClient, DavResource } from '@webdav-client/core';
import type { Platform } from '@webdav-client/platform-api';
import { previewKind } from '../preview/types.js';
import {
  isSvgName,
  probeImageExtraMeta,
  probeMediaExtraMeta,
  probePdfExtraMeta,
  probeSvgExtraMeta,
  probeTextExtraMeta,
  type MetaUpdate,
} from '../preview/metaProbe.js';

const TEXT_LIMIT = 512 * 1024;

type Source<T> = Ref<T> | ComputedRef<T> | (() => T);

export function usePreviewSheetMedia(opts: {
  open: Source<boolean>;
  enabled: Source<boolean>;
  item: Source<DavResource | null>;
  client: Source<DavClient | null>;
  blobLoader: Source<((item: DavResource) => Promise<Blob>) | null | undefined>;
  platform?: Source<Platform | null>;
}) {
  const loading = ref(false);
  const error = ref<string | null>(null);
  const objectUrl = ref<string | null>(null);
  const textContent = ref<string | null>(null);
  const revokePreview = ref<(() => void) | null>(null);
  const showRaw = ref(false);
  const mediaRef = ref<HTMLImageElement | HTMLVideoElement | HTMLAudioElement | null>(null);
  const extraMeta = ref<{ key: string; label: string; value: string }[]>([]);
  const statMeta = ref<DavResource | null>(null);
  const kind = computed(() => {
    const item = toValue(opts.item);
    return item ? previewKind(item) : null;
  });

  function upsertExtra(id: string, label: string, value: string) {
    if (value == null || value === '') {
      extraMeta.value = extraMeta.value.filter((row) => row.key !== id);
      return;
    }
    const next = [...extraMeta.value];
    const index = next.findIndex((row) => row.key === id);
    if (index >= 0) next[index] = { key: id, label, value };
    else next.push({ key: id, label, value });
    extraMeta.value = next;
  }

  const metaUpdate: MetaUpdate = (id, label, value) => upsertExtra(id, label, value);

  async function runStaticProbes(blob: Blob, item: DavResource, previewType: string) {
    if (toValue(opts.blobLoader)) return;
    try {
      if (previewType === 'text' && textContent.value != null) {
        probeTextExtraMeta(textContent.value, metaUpdate, {
          type: item.mime || undefined,
          mime: item.mime,
        });
        if (isSvgName(item.name, item.mime)) {
          probeSvgExtraMeta(textContent.value, metaUpdate);
        }
      }
      if (previewType === 'image') {
        if (isSvgName(item.name, item.mime)) {
          probeSvgExtraMeta(textContent.value ?? (await blob.text()), metaUpdate);
        } else {
          const buffer = await blob.slice(0, 65536).arrayBuffer();
          probeImageExtraMeta(buffer, metaUpdate);
        }
      }
      if (previewType === 'pdf') {
        const buffer = await blob.slice(0, 1024).arrayBuffer();
        probePdfExtraMeta(buffer, metaUpdate);
      }
    } catch {
      // Metadata probes are best-effort.
    }
  }

  function onMediaLoaded() {
    const element = mediaRef.value;
    const item = toValue(opts.item);
    const previewType = kind.value;
    if (!element || !item || !previewType) return;
    const type =
      item.mime ||
      (previewType === 'image'
        ? 'image/*'
        : previewType === 'video'
          ? 'video/*'
          : previewType === 'audio'
            ? 'audio/*'
            : '');
    probeMediaExtraMeta(element, { size: item.size, mime: item.mime }, type, metaUpdate);
  }

  function revoke() {
    revokePreview.value?.();
    revokePreview.value = null;
    if (objectUrl.value) {
      if (objectUrl.value.startsWith('blob:')) URL.revokeObjectURL(objectUrl.value);
      objectUrl.value = null;
    }
  }

  async function setPreviewBlob(fileName: string, blob: Blob, preferHostUrl: boolean) {
    revoke();
    const platform = opts.platform ? toValue(opts.platform) : null;
    if (preferHostUrl && platform?.shell.createPreviewUrl) {
      const preview = await platform.shell.createPreviewUrl(fileName, blob);
      objectUrl.value = preview.url;
      revokePreview.value = preview.revoke;
      return;
    }
    objectUrl.value = URL.createObjectURL(blob);
  }

  function clear() {
    revoke();
    loading.value = false;
    textContent.value = null;
    error.value = null;
    statMeta.value = null;
    showRaw.value = false;
    extraMeta.value = [];
    mediaRef.value = null;
  }

  async function load() {
    clear();
    const target = toValue(opts.item);
    const client = toValue(opts.client);
    const blobLoader = toValue(opts.blobLoader);
    const previewType = kind.value;
    if (!target) return;
    if (client && !blobLoader) {
      void client
        .stat(target.path)
        .then((fresh) => {
          if (toValue(opts.item) === target) statMeta.value = fresh;
        })
        .catch(() => {
          // Keep the listing item's fields as a fallback.
        });
    }
    if (!previewType || (!client && !blobLoader)) return;
    loading.value = true;
    try {
      const blob = blobLoader
        ? await blobLoader(target)
        : await (await client!.get(target.path)).blob();
      if (toValue(opts.item) !== target) return;
      if (previewType === 'text') {
        const slice = blob.size > TEXT_LIMIT ? blob.slice(0, TEXT_LIMIT) : blob;
        textContent.value = await slice.text();
        void runStaticProbes(blob, target, previewType);
      } else if (previewType === 'image' && isSvgName(target.name, target.mime)) {
        await setPreviewBlob(target.name, blob, false);
        const slice = blob.size > TEXT_LIMIT ? blob.slice(0, TEXT_LIMIT) : blob;
        textContent.value = await slice.text();
        void runStaticProbes(blob, target, previewType);
      } else {
        const platform = opts.platform ? toValue(opts.platform) : null;
        const preferHostUrl = previewType === 'pdf' && platform?.shell.kind === 'desktop';
        await setPreviewBlob(target.name, blob, preferHostUrl);
        if (previewType === 'pdf' || previewType === 'image') {
          void runStaticProbes(blob, target, previewType);
        }
      }
    } catch (cause) {
      if (toValue(opts.item) !== target) return;
      error.value = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (toValue(opts.item) === target) loading.value = false;
    }
  }

  watch(
    () => toValue(opts.item),
    () => {
      if (toValue(opts.open) && toValue(opts.enabled)) void load();
    },
  );

  onUnmounted(revoke);

  return {
    loading,
    error,
    objectUrl,
    textContent,
    showRaw,
    mediaRef,
    extraMeta,
    statMeta,
    kind,
    load,
    clear,
    onMediaLoaded,
  };
}
