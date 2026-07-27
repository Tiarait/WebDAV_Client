import type { InjectionKey } from 'vue';

export interface AppBranding {
  appName: string;
  appVersion: string;
  authorLabel: string;
  authorUrl: string;
  feedbackEmail: string;
  openExternal: (url: string) => void | Promise<void>;
}

export const brandingKey: InjectionKey<AppBranding> = Symbol('appBranding');
