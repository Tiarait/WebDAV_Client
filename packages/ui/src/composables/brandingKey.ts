import type { InjectionKey } from 'vue';

export interface AppBranding {
  appName: string;
  appVersion: string;
  authorLabel: string;
  authorUrl: string;
  feedbackEmail: string;
  /** Source repository (GitHub, etc.). */
  repoUrl: string;
  openExternal: (url: string) => void | Promise<void>;
}

export const brandingKey: InjectionKey<AppBranding> = Symbol('appBranding');

/** Opens the About dialog (provided by Shell). */
export const openAboutKey: InjectionKey<() => void> = Symbol('openAbout');
