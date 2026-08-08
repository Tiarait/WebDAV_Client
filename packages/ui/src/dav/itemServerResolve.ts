import type { DavClient, DavResource } from '@webdav-client/core';

/**
 * Resolve which saved server owns a listing item.
 * Absolute `item.href` origin wins (authoritative after cross-server copy);
 * then pane/tag hint; then active server.
 */
export function resolveServerIdForItem(
  item: DavResource,
  opts: {
    hint?: string | null;
    tagServerId?: string | null;
    servers: Array<{ id: string; url: string }>;
    activeId?: string | null;
    activeBaseUrl?: string | null;
    secondaryId?: string | null;
    secondaryBaseUrl?: string | null;
  },
): string | null {
  const href = item.href || '';
  // Absolute PROPFIND href is authoritative — prefer over pane hint so Open/preview
  // never stick to the left/active server after a cross-server copy.
  if (/^https?:\/\//i.test(href)) {
    const matched = matchServerIdByHref(href, opts.servers, {
      activeId: opts.activeId ?? null,
      activeBaseUrl: opts.activeBaseUrl ?? null,
      secondaryId: opts.secondaryId ?? null,
      secondaryBaseUrl: opts.secondaryBaseUrl ?? null,
    });
    if (matched) return matched;
  }

  if (opts.hint) return opts.hint;
  if (opts.tagServerId) return opts.tagServerId;

  return opts.activeId ?? null;
}

function originsEqual(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

function matchServerIdByHref(
  href: string,
  servers: Array<{ id: string; url: string }>,
  ctx: {
    activeId: string | null;
    activeBaseUrl: string | null;
    secondaryId: string | null;
    secondaryBaseUrl: string | null;
  },
): string | null {
  let abs: URL;
  try {
    abs = new URL(href);
  } catch {
    return null;
  }

  // Prefer pane bases first (active / secondary) — same origin can appear twice.
  if (ctx.secondaryBaseUrl && originsEqual(ctx.secondaryBaseUrl, abs.href)) {
    return ctx.secondaryId;
  }
  if (ctx.activeBaseUrl && originsEqual(ctx.activeBaseUrl, abs.href)) {
    return ctx.activeId;
  }

  for (const s of servers) {
    try {
      const base = new URL(s.url);
      if (base.origin !== abs.origin) continue;
      const basePath = base.pathname.replace(/\/+$/, '') || '';
      if (!basePath || basePath === '/' || abs.pathname.startsWith(basePath + '/') || abs.pathname === basePath) {
        return s.id;
      }
    } catch {
      /* ignore bad server url */
    }
  }
  return null;
}

/** Sync client for the active or secondary pane when already connected. */
export function resolveClientForServerId(
  serverId: string | null | undefined,
  opts: {
    activeId: string | null;
    activeClient: DavClient | null;
    secondaryId: string | null;
    secondaryClient: DavClient | null;
  },
): DavClient | null {
  if (!serverId) return opts.activeClient;
  if (serverId === opts.activeId) return opts.activeClient;
  if (serverId === opts.secondaryId) return opts.secondaryClient;
  return null;
}
