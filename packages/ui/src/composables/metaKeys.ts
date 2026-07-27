import type { InjectionKey } from 'vue';
import type { useItemTags } from './useItemTags.js';
import type { usePins } from './usePins.js';

export type PinsApi = ReturnType<typeof usePins>;
export type ItemTagsApi = ReturnType<typeof useItemTags>;

export const pinsKey: InjectionKey<PinsApi> = Symbol('wd-pins');
export const itemTagsKey: InjectionKey<ItemTagsApi> = Symbol('wd-item-tags');
