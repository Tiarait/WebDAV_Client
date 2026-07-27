import { computed, ref, watch, type ComputedRef, type Ref } from 'vue';
import type { TagColor } from '../useItemTags.js';
import type { useTagBrowse } from '../useTagBrowse.js';

export function useTagBrowsePanes(deps: {
  tagBrowse: ReturnType<typeof useTagBrowse>;
  dualPane: ComputedRef<boolean>;
  pathSync: Ref<boolean>;
}) {
  const tagBrowseOnA = ref(false);
  const tagBrowseOnB = ref(false);

  const tagBrowseShowingA = computed(
    () => deps.tagBrowse.active.value && tagBrowseOnA.value,
  );
  const tagBrowseMirrored = computed(
    () => deps.tagBrowse.active.value && tagBrowseOnB.value && deps.dualPane.value,
  );

  function exitTagBrowseAll() {
    tagBrowseOnA.value = false;
    tagBrowseOnB.value = false;
    deps.tagBrowse.exit();
  }

  /** Leave the tag filter on one pane; drop the shared dataset only if unused. */
  function dismissTagBrowseOn(pane: 'a' | 'b') {
    if (deps.pathSync.value) {
      exitTagBrowseAll();
      return;
    }
    if (pane === 'a') tagBrowseOnA.value = false;
    else tagBrowseOnB.value = false;
    if (!tagBrowseOnA.value && !tagBrowseOnB.value) deps.tagBrowse.exit();
  }

  watch(
    () => deps.tagBrowse.active.value,
    (on) => {
      if (!on) {
        tagBrowseOnA.value = false;
        tagBrowseOnB.value = false;
      }
    },
  );

  return {
    tagBrowseOnA,
    tagBrowseOnB,
    tagBrowseShowingA,
    tagBrowseMirrored,
    exitTagBrowseAll,
    dismissTagBrowseOn,
  };
}

export type TagBrowsePanes = ReturnType<typeof useTagBrowsePanes>;

export type OpenTagFilterFn = (color: TagColor) => Promise<void>;
