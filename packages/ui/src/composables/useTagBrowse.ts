import { computed, ref } from 'vue';
import {
  DavError,
  type DavClient,
  type DavResource,
} from '@webdav-client/core';
import { t } from '../i18n/index.js';
import {
  TAG_PALETTE,
  type TagColor,
  type useItemTags,
} from './useItemTags.js';

export interface TagBrowseMeta {
  serverId: string;
  serverLabel: string;
  serverColorHex: string | null;
  /** Real WebDAV href (item.href is namespaced for listing keys). */
  realHref: string;
}

/** Stable listing key so the same path on two servers stays two rows. */
export function tagBrowseHref(serverId: string, path: string): string {
  const p = String(path || '/').replace(/\/+$/, '') || '/';
  return `wd-tag://${encodeURIComponent(serverId)}${p.startsWith('/') ? p : `/${p}`}`;
}

/**
 * Finder-style “browse by tag”: aggregate tagged paths from all saved
 * (“mounted”) servers. Missing files drop their tag; unreachable servers
 * keep tags (like an offline volume) but omit items from the listing.
 */
export function useTagBrowse(deps: {
  tags: ReturnType<typeof useItemTags>;
  knownServerIds: () => string[];
  getClientFor: (serverId: string) => Promise<DavClient | null>;
  getServerLabel: (serverId: string) => string;
  getServerColorHex: (serverId: string) => string | null;
  /** Only this server may auto-drop tags on confirmed 404 (active session). */
  activeServerId?: () => string | null;
}) {
  const activeColor = ref<TagColor | null>(null);
  const items = ref<DavResource[]>([]);
  const metaByHref = ref<Map<string, TagBrowseMeta>>(new Map());
  const loading = ref(false);

  const active = computed(() => activeColor.value != null);

  const title = computed(() => {
    if (!activeColor.value) return '';
    const sw = TAG_PALETTE.find((p) => p.id === activeColor.value);
    return sw ? t(sw.labelKey) : t('Tags');
  });

  function metaFor(item: DavResource): TagBrowseMeta | null {
    return metaByHref.value.get(item.href) ?? null;
  }

  async function refresh() {
    const color = activeColor.value;
    if (!color) {
      items.value = [];
      metaByHref.value = new Map();
      return;
    }
    loading.value = true;
    try {
      const entries = deps.tags.entriesFor(color, deps.knownServerIds());
      const next: DavResource[] = [];
      const meta = new Map<string, TagBrowseMeta>();
      const clients = new Map<string, DavClient | null>();

      async function clientFor(serverId: string): Promise<DavClient | null> {
        if (clients.has(serverId)) return clients.get(serverId) ?? null;
        const c = await deps.getClientFor(serverId);
        clients.set(serverId, c);
        return c;
      }

      for (const { serverId, path } of entries) {
        const client = await clientFor(serverId);
        if (!client) continue; // unreachable / no credentials — keep tag
        const label = deps.getServerLabel(serverId);
        try {
          const res = await client.stat(path);
          if (!res) {
            // Some servers omit `self` on Depth 0 — do not drop the tag.
            continue;
          }
          const href = tagBrowseHref(serverId, res.path || path);
          next.push({ ...res, href });
          meta.set(href, {
            serverId,
            serverLabel: label,
            serverColorHex: deps.getServerColorHex(serverId),
            realHref: res.href,
          });
        } catch (e) {
          // Only drop tags for the active/session server on a hard 404.
          // Cross-server probe errors must not wipe local tags (proxy/CORS/auth).
          const activeId = deps.activeServerId?.() ?? null;
          if (
            activeId &&
            serverId === activeId &&
            e instanceof DavError &&
            (e.status === 404 || e.status === 410)
          ) {
            deps.tags.set(path, null, serverId);
          }
        }
      }
      items.value = next;
      metaByHref.value = meta;
    } finally {
      loading.value = false;
    }
  }

  async function open(color: TagColor) {
    activeColor.value = color;
    await refresh();
  }

  function exit() {
    activeColor.value = null;
    items.value = [];
    metaByHref.value = new Map();
    loading.value = false;
  }

  return {
    active,
    activeColor,
    items,
    loading,
    title,
    metaFor,
    open,
    exit,
    refresh,
  };
}
