import { ref } from 'vue';
import {
  EDITOR_PREVIEW_DEBOUNCE_LARGE_MS,
  EDITOR_PREVIEW_DEBOUNCE_MS,
  previewSourceSlice,
} from '../editor/textLimits.js';
import { parseMdOutline, type MdOutlineHeading } from '../editor/mdOutline.js';
import { renderMarkdown } from '../preview/markdown.js';

/** MD / HTML / SVG preview panes + markdown outline for the text editor sheet. */
export function createEditorPreview(opts: {
  isMarkdown: { readonly value: boolean };
  isSvg: { readonly value: boolean };
  showPreview: { readonly value: boolean };
  perfMode: { readonly value: boolean };
}) {
  const previewHtml = ref('');
  const previewTruncated = ref(false);
  const htmlPreviewSrc = ref('');
  const svgPreviewUrl = ref('');
  const outlineOpen = ref(false);
  const outlineItems = ref<MdOutlineHeading[]>([]);

  let previewTimer: ReturnType<typeof setTimeout> | null = null;
  let outlineTimer: ReturnType<typeof setTimeout> | null = null;

  function revokeSvgPreviewUrl() {
    if (svgPreviewUrl.value) {
      URL.revokeObjectURL(svgPreviewUrl.value);
      svgPreviewUrl.value = '';
    }
  }

  function setSvgPreview(text: string) {
    revokeSvgPreviewUrl();
    const body = String(text || '').trim();
    if (!body) return;
    try {
      svgPreviewUrl.value = URL.createObjectURL(
        new Blob([body], { type: 'image/svg+xml' }),
      );
    } catch {
      svgPreviewUrl.value = '';
    }
  }

  function schedulePreview(text: string) {
    if (!opts.showPreview.value) return;
    if (previewTimer) clearTimeout(previewTimer);

    const large = opts.perfMode.value || text.length > 48_000;
    const delay = large
      ? EDITOR_PREVIEW_DEBOUNCE_LARGE_MS
      : EDITOR_PREVIEW_DEBOUNCE_MS;

    const paint = () => {
      previewTimer = null;
      if (opts.isMarkdown.value) {
        const { text: slice, truncated } = previewSourceSlice(text);
        previewTruncated.value = truncated;
        previewHtml.value = renderMarkdown(slice);
        htmlPreviewSrc.value = '';
        revokeSvgPreviewUrl();
        return;
      }
      previewTruncated.value = false;
      previewHtml.value = '';
      if (opts.isSvg.value) {
        htmlPreviewSrc.value = '';
        setSvgPreview(text);
        return;
      }
      // HTML: full document in iframe — truncating breaks markup.
      revokeSvgPreviewUrl();
      htmlPreviewSrc.value = text;
    };

    if (!large && text.length < 12_000) {
      paint();
      return;
    }
    previewTimer = setTimeout(paint, delay);
  }

  function scheduleOutline(text: string) {
    if (!opts.isMarkdown.value) {
      outlineItems.value = [];
      return;
    }
    if (outlineTimer) clearTimeout(outlineTimer);
    const delay = opts.perfMode.value || text.length > 48_000 ? 280 : 80;
    outlineTimer = setTimeout(() => {
      outlineTimer = null;
      outlineItems.value = parseMdOutline(text);
    }, delay);
  }

  function resetPreviewState() {
    outlineOpen.value = false;
    outlineItems.value = [];
    previewHtml.value = '';
    htmlPreviewSrc.value = '';
    previewTruncated.value = false;
    revokeSvgPreviewUrl();
  }

  function disposePreview() {
    if (previewTimer) clearTimeout(previewTimer);
    if (outlineTimer) clearTimeout(outlineTimer);
    previewTimer = null;
    outlineTimer = null;
    revokeSvgPreviewUrl();
  }

  return {
    previewHtml,
    previewTruncated,
    htmlPreviewSrc,
    svgPreviewUrl,
    outlineOpen,
    outlineItems,
    schedulePreview,
    scheduleOutline,
    resetPreviewState,
    disposePreview,
  };
}

export type { MdOutlineHeading };
