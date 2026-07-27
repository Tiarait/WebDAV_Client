import type { InjectionKey } from 'vue';
import type { useBrowserApp } from '../composables/useBrowserApp.js';

/** Full browser/desktop controller from `useBrowserApp`. */
export type BrowserApp = ReturnType<typeof useBrowserApp>;

export const browserAppKey: InjectionKey<BrowserApp> = Symbol('browserApp');
