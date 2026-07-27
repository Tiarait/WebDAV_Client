import { invoke } from '@tauri-apps/api/core';
import type { SecureStore } from '@webdav-client/platform-api';

/** Maps to Rust commands `secret_get` / `secret_set` / `secret_delete` (OS keyring). */
export function createKeyringSecrets(): SecureStore {
  return {
    async get(key) {
      return invoke<string | null>('secret_get', { key });
    },
    async set(key, value) {
      await invoke('secret_set', { key, value });
    },
    async delete(key) {
      await invoke('secret_delete', { key });
    },
  };
}
