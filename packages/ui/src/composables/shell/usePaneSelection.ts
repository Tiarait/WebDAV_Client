import { computed, watch, type ComputedRef } from 'vue';
import type { DavResource } from '@webdav-client/core';
import type { useAppPrefs } from '../useAppPrefs.js';
import type { useSelection } from '../useSelection.js';

export interface PaneSelectionDeps {
  appPrefs: ReturnType<typeof useAppPrefs>;
  dualPane: ComputedRef<boolean>;
  selection: ReturnType<typeof useSelection>;
  secondarySelection: ReturnType<typeof useSelection>;
  listingItems: ComputedRef<DavResource[]>;
  secondaryListingItems: ComputedRef<DavResource[]>;
}

/**
 * Multi-select chrome and exclusive dual-pane selection (Total Commander–style).
 */
export function usePaneSelection(deps: PaneSelectionDeps) {
  const {
    appPrefs,
    dualPane,
    selection,
    secondarySelection,
    listingItems,
    secondaryListingItems,
  } = deps;

  /**
   * Chrome for multi-select (topbar glow, selection toolbar, hide row menus).
   * With double-click-to-open, a single highlighted item stays “quiet” — like Finder.
   */
  const selectionChrome = computed(() => {
    const quiet = (n: number) =>
      n > 0 && !(appPrefs.prefs.value.doubleClickToOpen && n === 1);
    if (quiet(selection.count.value)) return true;
    if (dualPane.value && quiet(secondarySelection.count.value)) return true;
    return false;
  });

  const secondarySelectionChrome = computed(() => {
    const n = secondarySelection.count.value;
    if (n <= 0) return false;
    if (appPrefs.prefs.value.doubleClickToOpen && n === 1) return false;
    return true;
  });

  const primarySelectionChrome = computed(() => {
    const n = selection.count.value;
    if (n <= 0) return false;
    if (appPrefs.prefs.value.doubleClickToOpen && n === 1) return false;
    return true;
  });

  watch(
    selectionChrome,
    (on) => {
      if (typeof document === 'undefined') return;
      document.body.classList.toggle('wd-selection-mode', on);
    },
    { immediate: true },
  );

  /**
   * Dual-pane selections are exclusive: starting a selection on one pane
   * clears the other (Total Commander–style). Cross-pane union would break
   * copy/move/delete when panes point at different servers.
   */
  function claimPaneSelection(pane: 'a' | 'b') {
    if (!dualPane.value) return;
    if (pane === 'a') {
      if (secondarySelection.count.value > 0) secondarySelection.clear();
    } else if (selection.count.value > 0) {
      selection.clear();
    }
  }

  function selectAllOnPane(pane: 'a' | 'b') {
    claimPaneSelection(pane);
    if (pane === 'b') secondarySelection.selectAll(secondaryListingItems.value);
    else selection.selectAll(listingItems.value);
  }

  function toggleOnPane(pane: 'a' | 'b', item: DavResource) {
    claimPaneSelection(pane);
    if (pane === 'b') secondarySelection.toggle(item);
    else selection.toggle(item);
  }

  return {
    selectionChrome,
    secondarySelectionChrome,
    primarySelectionChrome,
    claimPaneSelection,
    selectAllOnPane,
    toggleOnPane,
  };
}

export type PaneSelection = ReturnType<typeof usePaneSelection>;
