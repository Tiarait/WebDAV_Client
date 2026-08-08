import { ref } from 'vue';
import type { DavClient } from '@webdav-client/core';
import { detectServerSyncCollection } from './serverSync.js';

function normBase(url: string): string {
  return String(url || '')
    .trim()
    .replace(/\/+$/, '')
    .toLowerCase();
}

const byBase = ref<Map<string, boolean>>(new Map());

export function setServerSyncCollection(baseUrl: string, enabled: boolean) {
  const key = normBase(baseUrl);
  if (!key) return;
  const next = new Map(byBase.value);
  next.set(key, enabled);
  byBase.value = next;
}

export function canServerSyncCollection(baseUrl: string | null | undefined): boolean {
  if (!baseUrl) return false;
  return byBase.value.get(normBase(baseUrl)) === true;
}

export function clearServerSyncCollection() {
  byBase.value = new Map();
}

export async function refreshServerSyncCapability(opts: {
  client: DavClient;
}): Promise<boolean> {
  const enabled = await detectServerSyncCollection(opts.client);
  setServerSyncCollection(opts.client.baseUrl, enabled);
  return enabled;
}
