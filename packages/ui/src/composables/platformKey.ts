import type { InjectionKey } from 'vue';
import type { Platform } from '@webdav-client/platform-api';

export const platformKey: InjectionKey<Platform> = Symbol('platform');
