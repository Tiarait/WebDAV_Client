import type { SecureStore } from '@webdav-client/platform-api';

const MEMORY = new Map<string, string>();

/**
 * Web secrets: passwords in localStorage (pred stores them with server meta).
 * Desktop/Tauri should use OS keychain instead.
 */
export function createMemorySecrets(): SecureStore {
  return {
    async get(key) {
      if (typeof localStorage !== 'undefined') return localStorage.getItem(key);
      return MEMORY.get(key) ?? null;
    },
    async set(key, value) {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
        return;
      }
      MEMORY.set(key, value);
    },
    async delete(key) {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
        return;
      }
      MEMORY.delete(key);
    },
  };
}
