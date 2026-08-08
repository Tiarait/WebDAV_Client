import {
  computed,
  onUnmounted,
  ref,
  toValue,
  watch,
  type ComputedRef,
  type Ref,
} from 'vue';
import type { DavClient, DavResource } from '@webdav-client/core';
import { formatBytes } from '@webdav-client/core';
import type { Platform } from '@webdav-client/platform-api';
import { fetchFullCapped, getMaxPreviewBlobBytes } from '../archive/rangeFetch.js';
import {
  archiveKindLabel,
  gzipInnerFileName,
  isPlainGzipFile,
  isUnsupportedArchive,
} from '../archive/formatDetect.js';
import { inflateGzipForPreview } from '../archive/gzipPreview.js';
import { previewKind } from '../preview/types.js';
import {
  resolveMediaElementUrl,
} from '../preview/streamUrl.js';
import { extractAudioCover } from '../listing/audioCover.js';
import { peekListingThumb } from '../listing/thumbLoader.js';
import { t } from '../i18n/index.js';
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
/** Wait before starting a heavy authenticated fetch while the user flips siblings. */
const NAV_DEBOUNCE_MS = 160;

type Source<T> = Ref<T> | ComputedRef<T> | (() => T);

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

export function usePreviewSheetMedia(opts: {
  open: Source<boolean>;
  enabled: Source<boolean>;
  item: Source<DavResource | null>;
  client: Source<DavClient | null>;
  blobLoader: Source<((item: DavResource, signal?: AbortSignal) => Promise<Blob>) | null | undefined>;
  platform?: Source<Platform | null>;
}) {
  const loading = ref(false);
  const error = ref<string | null>(null);
  /** Large file: wait for an explicit user tap instead of auto-buffering. */
  const needsConfirm = ref(false);
  /** Why the confirm gate is shown — drives copy + CTA in PreviewSheet. */
  const confirmKind = ref<'large' | 'stream-failed' | 'open-external' | null>(null);
  const confirmSizeLabel = ref('');
  const objectUrl = ref<string | null>(null);
  /** Blurred backdrop for audio (embedded cover or listing thumb). */
  const coverUrl = ref<string | null>(null);
  const textContent = ref<string | null>(null);
  const revokePreview = ref<(() => void) | null>(null);
  const showRaw = ref(false);
  const mediaRef = ref<
    HTMLImageElement | HTMLVideoElement | HTMLAudioElement | HTMLIFrameElement | null
  >(null);
  const extraMeta = ref<{ key: string; label: string; value: string }[]>([]);
  const statMeta = ref<DavResource | null>(null);
  /** True when objectUrl is a direct HTTP(S) stream (not blob:/asset). */
  const usingStreamUrl = ref(false);
  let loadAbort: AbortController | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let streamFallbackTried = false;
  let coverOwned = false;
  /** True while we intentionally clear media src — ignore the resulting @error. */
  let ignoreMediaError = false;
  /** Invalidates pending `stopMediaElement` clear so callers can hold the guard longer. */
  let stopMediaGuardToken: object | null = null;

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

  async function runStaticProbes(
    blob: Blob,
    item: DavResource,
    previewType: string,
    previewName?: string,
  ) {
    if (toValue(opts.blobLoader)) return;
    const name = previewName || item.name;
    try {
      if (previewType === 'text' && textContent.value != null) {
        probeTextExtraMeta(textContent.value, metaUpdate, {
          type: item.mime || undefined,
          mime: item.mime,
        });
        if (isSvgName(name, item.mime)) {
          probeSvgExtraMeta(textContent.value, metaUpdate);
        }
      }
      if (previewType === 'image') {
        if (isSvgName(name, item.mime)) {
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
    if (element instanceof HTMLIFrameElement) return;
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

  function offerStreamFailedConfirm(target: DavResource | null | undefined) {
    // Keep ignoreMediaError true through stop/revoke so clearing <video src>
    // cannot overwrite needsConfirm with "Failed to load preview."
    ignoreMediaError = true;
    stopMediaElement();
    // Invalidate stopMediaElement's 0ms clear — we hold the guard ourselves.
    stopMediaGuardToken = {};
    revoke();
    needsConfirm.value = true;
    const platform = opts.platform ? toValue(opts.platform) : null;
    // Desktop webview often cannot decode MKV/etc. — never pull 100MB+ into JS memory.
    // Offer OS player via direct DAV URL (Basic auth embedded when needed).
    confirmKind.value =
      platform?.shell.kind === 'desktop' ? 'open-external' : 'stream-failed';
    confirmSizeLabel.value =
      target?.size != null && target.size > 0 ? formatBytes(target.size) : '';
    loading.value = false;
    error.value = null;
    window.setTimeout(() => {
      ignoreMediaError = false;
    }, 50);
  }

  /**
   * Stream URL failed in the media element.
   * Never silent-blob — ask first (video/audio/image/PDF). Initial loads
   * without a media-safe URL still use authenticated blob (desktop Basic).
   */
  function onMediaError() {
    // stopMediaElement() / remount clears src and fires a spurious error —
    // that used to abort Range streaming and download the whole file as blob.
    if (ignoreMediaError) return;
    const el = mediaRef.value;
    if (!el) return;
    const src =
      'currentSrc' in el && typeof el.currentSrc === 'string' && el.currentSrc
        ? el.currentSrc
        : 'src' in el && typeof (el as HTMLIFrameElement).src === 'string'
          ? (el as HTMLIFrameElement).src
          : '';
    if (!src) return;
    if (!usingStreamUrl.value || streamFallbackTried) {
      if (usingStreamUrl.value && !error.value) {
        error.value = t('Failed to load preview.');
      }
      return;
    }
    streamFallbackTried = true;
    usingStreamUrl.value = false;
    const target = toValue(opts.item);
    const previewType = kind.value;
    if (
      previewType === 'video' ||
      previewType === 'audio' ||
      previewType === 'image' ||
      previewType === 'pdf'
    ) {
      offerStreamFailedConfirm(target);
      return;
    }
    void load({ forceBlob: true, skipDebounce: true });
  }

  function abortLoad() {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (!loadAbort) return;
    loadAbort.abort();
    loadAbort = null;
  }

  /** Stop playback and detach src so the browser can drop buffered media. */
  function stopMediaElement() {
    const el = mediaRef.value;
    if (!el) return;
    ignoreMediaError = true;
    try {
      if ('pause' in el) el.pause();
      el.removeAttribute('src');
      el.querySelectorAll?.('source').forEach((node) => {
        (node as HTMLSourceElement).removeAttribute('src');
      });
      if ('load' in el && typeof el.load === 'function') el.load();
    } catch {
      // Best-effort cleanup.
    }
    // Resource selection / @error can be async — keep the guard briefly.
    // Do not clear ignoreMediaError here if a caller (offerStreamFailedConfirm)
    // holds it longer; only clear when still set from this path alone.
    const token = {};
    stopMediaGuardToken = token;
    window.setTimeout(() => {
      if (stopMediaGuardToken === token) ignoreMediaError = false;
    }, 0);
  }

  function revokeCover() {
    if (coverOwned && coverUrl.value?.startsWith('blob:')) {
      URL.revokeObjectURL(coverUrl.value);
    }
    coverOwned = false;
    coverUrl.value = null;
  }

  function revoke() {
    revokePreview.value?.();
    revokePreview.value = null;
    if (objectUrl.value) {
      if (objectUrl.value.startsWith('blob:')) URL.revokeObjectURL(objectUrl.value);
      objectUrl.value = null;
    }
    usingStreamUrl.value = false;
  }

  function setCoverFromListing(item: DavResource) {
    const cached = peekListingThumb(item, toValue(opts.client));
    if (!cached) return false;
    revokeCover();
    coverUrl.value = cached;
    coverOwned = false;
    return true;
  }

  async function setCoverFromAudioBlob(blob: Blob) {
    try {
      const head = new Uint8Array(await blob.slice(0, 3 * 1024 * 1024).arrayBuffer());
      const cover = extractAudioCover(head);
      if (!cover) return false;
      revokeCover();
      coverUrl.value = URL.createObjectURL(cover);
      coverOwned = true;
      return true;
    } catch {
      return false;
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

  function prepareRemote(client: DavClient, path: string) {
    const prepared = client.prepareGet(path);
    const platform = opts.platform ? toValue(opts.platform) : null;
    if (platform?.adaptBrowserDavRequest) {
      return platform.adaptBrowserDavRequest(prepared.url, prepared.headers);
    }
    return prepared;
  }

  /**
   * URL for `<video>` / `<audio>` / `<img>`.
   * Prefer adapted same-origin `/webdav-proxy/` when media-safe; else Basic
   * userinfo on the upstream URL so Range streaming works without a blob.
   */
  function tryResolveStreamUrl(client: DavClient, path: string): string | null {
    const prepared = client.prepareGet(path);
    const platform = opts.platform ? toValue(opts.platform) : null;
    const adapted = platform?.adaptBrowserDavRequest
      ? platform.adaptBrowserDavRequest(prepared.url, prepared.headers)
      : prepared;
    const url = resolveMediaElementUrl(prepared, adapted);
    if (!url) return null;
    if (/\/webdav-proxy/i.test(url) || /\/webdav-proxy/i.test(adapted.url)) {
      platform?.syncProxyAuth?.({ baseUrl: client.baseUrl });
    }
    return url;
  }

  function resetState() {
    stopMediaElement();
    revoke();
    revokeCover();
    loading.value = false;
    textContent.value = null;
    error.value = null;
    needsConfirm.value = false;
    confirmKind.value = null;
    confirmSizeLabel.value = '';
    statMeta.value = null;
    showRaw.value = false;
    extraMeta.value = [];
  }

  /** Cancel in-flight GET and drop blob/object URLs (sheet close / unmount). */
  function clear() {
    abortLoad();
    resetState();
    streamFallbackTried = false;
    mediaRef.value = null;
  }

  function overBlobCap(size: number | null | undefined, previewType: string): boolean {
    if (size == null || size <= getMaxPreviewBlobBytes()) return false;
    return (
      previewType === 'text' ||
      previewType === 'image' ||
      previewType === 'pdf' ||
      previewType === 'video' ||
      previewType === 'audio'
    );
  }

  async function loadAuthenticatedBlob(
    target: DavResource,
    client: DavClient | null,
    blobLoader: ((item: DavResource, signal?: AbortSignal) => Promise<Blob>) | null | undefined,
    previewType: string,
    ac: AbortController,
    optsLoad: { forceLarge?: boolean } = {},
  ): Promise<Blob | null> {
    const knownSize = target.size;
    if (overBlobCap(knownSize, previewType) && !optsLoad.forceLarge) {
      needsConfirm.value = true;
      confirmKind.value = 'large';
      confirmSizeLabel.value = formatBytes(knownSize!);
      return null;
    }

    let blob: Blob;
    if (blobLoader) {
      blob = await blobLoader(target, ac.signal);
    } else if (client) {
      let size = knownSize;
      if (size == null) {
        try {
          const fresh = await client.stat(target.path, ac.signal);
          size = fresh?.size ?? null;
        } catch {
          /* fall through */
        }
      }
      if (overBlobCap(size, previewType) && !optsLoad.forceLarge) {
        needsConfirm.value = true;
        confirmKind.value = 'large';
        confirmSizeLabel.value = size != null ? formatBytes(size) : '';
        return null;
      }
      const remote = prepareRemote(client, target.path);
      if (size == null) {
        const bytes = await fetchFullCapped(
          remote.url,
          remote.headers,
          getMaxPreviewBlobBytes(),
          null,
          ac.signal,
        );
        blob = new Blob([new Uint8Array(bytes)]);
      } else {
        const res = await client.get(target.path, ac.signal);
        blob = await res.blob();
      }
    } else {
      return null;
    }

    if (overBlobCap(blob.size, previewType) && !optsLoad.forceLarge) {
      needsConfirm.value = true;
      confirmKind.value = 'large';
      confirmSizeLabel.value = formatBytes(blob.size);
      return null;
    }
    return blob;
  }

  async function applyBlob(
    target: DavResource,
    blob: Blob,
    previewType: string,
    ac: AbortController,
    previewName?: string,
  ) {
    const name = previewName || target.name;
    if (previewType === 'text') {
      const slice = blob.size > TEXT_LIMIT ? blob.slice(0, TEXT_LIMIT) : blob;
      textContent.value = await slice.text();
      if (ac.signal.aborted || toValue(opts.item) !== target) return;
      void runStaticProbes(blob, target, previewType, name);
      return;
    }
    if (previewType === 'image' && isSvgName(name, target.mime)) {
      const typed =
        blob.type && /svg/i.test(blob.type)
          ? blob
          : new Blob([await blob.arrayBuffer()], { type: 'image/svg+xml' });
      // Desktop WKWebView often fails blob: SVG in <img>; asset protocol is reliable.
      const preferHost =
        (opts.platform ? toValue(opts.platform) : null)?.shell.kind === 'desktop';
      await setPreviewBlob(name, typed, preferHost);
      if (ac.signal.aborted || toValue(opts.item) !== target) return;
      const slice = typed.size > TEXT_LIMIT ? typed.slice(0, TEXT_LIMIT) : typed;
      textContent.value = await slice.text();
      void runStaticProbes(typed, target, previewType, name);
      return;
    }
    const platform = opts.platform ? toValue(opts.platform) : null;
    const preferHostUrl =
      platform?.shell.kind === 'desktop' &&
      (previewType === 'pdf' ||
        previewType === 'image' ||
        previewType === 'video' ||
        previewType === 'audio');
    await setPreviewBlob(name, blob, preferHostUrl);
    if (ac.signal.aborted || toValue(opts.item) !== target) return;
    if (previewType === 'audio') {
      if (!setCoverFromListing(target)) await setCoverFromAudioBlob(blob);
    }
    if (previewType === 'pdf' || previewType === 'image') {
      void runStaticProbes(blob, target, previewType, name);
    }
  }

  function applyArchiveFormatMeta(fileName: string) {
    const label = archiveKindLabel(fileName);
    if (label) upsertExtra('archiveFormat', t('Format'), label);
  }

  async function load(options: { forceBlob?: boolean; forceLarge?: boolean; skipDebounce?: boolean } = {}) {
    abortLoad();
    const target = toValue(opts.item);
    const client = toValue(opts.client);
    const blobLoader = toValue(opts.blobLoader);
    const previewType = kind.value;
    const gzipFile = !!target && isPlainGzipFile(target.name);
    if (!target) {
      resetState();
      return;
    }
    if (!previewType || (!client && !blobLoader)) {
      resetState();
      if (isUnsupportedArchive(target.name) || gzipFile) {
        applyArchiveFormatMeta(target.name);
      }
      // Still allow lightweight stat for non-previewable files (archives use their own loader).
      if (client && !blobLoader) {
        const ac = new AbortController();
        loadAbort = ac;
        void client
          .stat(target.path, ac.signal)
          .then((fresh) => {
            if (ac.signal.aborted) return;
            if (toValue(opts.item) === target) statMeta.value = fresh;
          })
          .catch(() => {});
      }
      return;
    }

    const run = async () => {
      const ac = new AbortController();
      loadAbort = ac;
      resetState();
      streamFallbackTried = options.forceBlob ? streamFallbackTried : false;
      if (gzipFile) applyArchiveFormatMeta(target.name);

      if (client && !blobLoader) {
        void client
          .stat(target.path, ac.signal)
          .then((fresh) => {
            if (ac.signal.aborted) return;
            if (toValue(opts.item) === target) statMeta.value = fresh;
          })
          .catch((err) => {
            if (isAbortError(err) || ac.signal.aborted) return;
          });
      }

      loading.value = true;
      try {
        // GZIP must be fetched + inflated — never stream the compressed payload into <img>/<video>.
        if (
          !gzipFile &&
          !options.forceBlob &&
          client &&
          !blobLoader &&
          (previewType === 'video' ||
            previewType === 'audio' ||
            previewType === 'pdf' ||
            (previewType === 'image' && !isSvgName(target.name, target.mime)))
        ) {
          const stream = tryResolveStreamUrl(client, target.path);
          if (stream) {
            objectUrl.value = stream;
            usingStreamUrl.value = true;
            if (previewType === 'audio') setCoverFromListing(target);
            return;
          }
          // Video/audio with no media-safe URL: never silent-blob — ask first.
          if (
            (previewType === 'video' || previewType === 'audio') &&
            !options.forceBlob
          ) {
            offerStreamFailedConfirm(target);
            return;
          }
        }

        const blob = await loadAuthenticatedBlob(
          target,
          client,
          blobLoader,
          previewType,
          ac,
          { forceLarge: options.forceLarge },
        );
        if (ac.signal.aborted || toValue(opts.item) !== target) return;
        if (!blob) return; // needsConfirm set

        let previewBlob = blob;
        let previewName = gzipInnerFileName(target.name) || target.name;
        if (gzipFile) {
          const inflated = inflateGzipForPreview(
            target.name,
            new Uint8Array(await blob.arrayBuffer()),
          );
          if (
            inflated.bytes.byteLength > getMaxPreviewBlobBytes() &&
            !options.forceLarge
          ) {
            needsConfirm.value = true;
            confirmKind.value = 'large';
            confirmSizeLabel.value = formatBytes(inflated.bytes.byteLength);
            return;
          }
          previewBlob = new Blob([inflated.bytes as BlobPart]);
          previewName = inflated.innerName;
          upsertExtra(
            'archiveUncompressed',
            t('Uncompressed size'),
            formatBytes(inflated.bytes.byteLength),
          );
          upsertExtra('archiveContents', t('Contents'), previewName);
        }

        await applyBlob(target, previewBlob, previewType, ac, previewName);
      } catch (cause) {
        if (isAbortError(cause) || ac.signal.aborted) return;
        if (toValue(opts.item) !== target) return;
        error.value = cause instanceof Error ? cause.message : String(cause);
      } finally {
        if (loadAbort === ac) loadAbort = null;
        if (toValue(opts.item) === target && !ac.signal.aborted) loading.value = false;
      }
    };

    // Stream URLs are cheap — no debounce. Authenticated blob fetches debounce while flipping.
    const willLikelyBlob =
      gzipFile ||
      options.forceBlob ||
      !!blobLoader ||
      !client ||
      !tryResolveStreamUrl(client, target.path);

    if (!options.skipDebounce && willLikelyBlob && !options.forceLarge) {
      resetState();
      loading.value = true;
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        void run();
      }, NAV_DEBOUNCE_MS);
      return;
    }

    await run();
  }

  function confirmLoadLarge() {
    // Desktop open-external is handled in PreviewSheet (emit open) — never blob.
    if (confirmKind.value === 'open-external') return;
    void load({ forceBlob: true, forceLarge: true, skipDebounce: true });
  }

  watch(
    () => {
      const open = toValue(opts.open);
      const enabled = toValue(opts.enabled);
      const item = toValue(opts.item);
      if (!open || !enabled || !item) return '';
      // Path only — etag/mtime refresh must not abort an in-flight media stream
      // (that cancelled Range GETs and forced a full blob download).
      return item.path;
    },
    (key) => {
      // Single entry point — avoids double load (open watcher + item watcher)
      // which aborted the first GET (DevTools "canceled").
      if (!key) return;
      void load();
    },
  );

  onUnmounted(clear);

  return {
    loading,
    error,
    needsConfirm,
    confirmKind,
    confirmSizeLabel,
    objectUrl,
    coverUrl,
    textContent,
    showRaw,
    mediaRef,
    extraMeta,
    statMeta,
    kind,
    load,
    clear,
    onMediaLoaded,
    onMediaError,
    confirmLoadLarge,
  };
}
