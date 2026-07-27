import { watch, type Ref } from 'vue';
import { refreshCapabilities } from '../../dav/capabilities.js';
import { refreshEtagFlags } from '../../listing/etagFlags.js';
import type { useAppLog } from '../useAppLog.js';
import type { useArchiveBrowser } from '../useArchiveBrowser.js';
import type { useClipboard } from '../useClipboard.js';
import type { useDavSession } from '../useDavSession.js';
import type { useFolderTree } from '../useFolderTree.js';
import type { useSearch } from '../useSearch.js';
import type { useSelection } from '../useSelection.js';

export interface ShellEffectsDeps {
  dav: ReturnType<typeof useDavSession>;
  tree: ReturnType<typeof useFolderTree>;
  search: ReturnType<typeof useSearch>;
  selection: ReturnType<typeof useSelection>;
  clipboard: ReturnType<typeof useClipboard>;
  archive: ReturnType<typeof useArchiveBrowser>;
  showingTree: Ref<boolean>;
  overlay: Ref<'none' | 'settings'>;
  sessionRestoring: Ref<boolean>;
  log: ReturnType<typeof useAppLog>;
  /** Fallback root label when no saved server is active (app name). */
  title: string;
  /** Active server label (or app name) — shown as the tree root node. */
  treeRootName: Ref<string>;
}

/**
 * Cross-cutting reactive wiring for the browser shell — body classes, tree
 * seeding, search reconfiguration, and error logging. Side-effect only; call
 * once from useBrowserApp's setup.
 */
export function useShellEffects(deps: ShellEffectsDeps) {
  const {
    dav,
    tree,
    search,
    selection,
    clipboard,
    archive,
    showingTree,
    overlay,
    sessionRestoring,
    log,
    title,
    treeRootName,
  } = deps;

  watch(
    [dav.busy, dav.session, sessionRestoring],
    () => {
      document.body.classList.toggle(
        'loading',
        sessionRestoring.value || (dav.busy.value && !dav.session.value),
      );
    },
    { immediate: true },
  );

  watch(dav.session, (s) => {
    if (!s) {
      showingTree.value = false;
      selection.clear();
      clipboard.clear();
      search.exit();
      archive.close();
      tree.clear(title);
      void refreshCapabilities(null);
      return;
    }
    tree.setRootName(treeRootName.value);
    void refreshCapabilities(s.client);
  });

  watch(treeRootName, (name) => {
    if (dav.session.value) tree.setRootName(name);
  });

  watch(
    [dav.path, dav.items],
    ([path, items]) => {
      refreshEtagFlags(dav.session.value?.baseUrl, path, items);
    },
    { immediate: true },
  );

  watch(dav.path, () => {
    selection.clear();
    if (search.active.value) search.exit();
  });

  watch([dav.path, dav.items, showingTree], () => {
    if (!showingTree.value || !dav.session.value) return;
    tree.seed(dav.path.value, dav.items.value);
  });

  watch([dav.session, dav.path, dav.items, search.active], () => {
    if (!dav.session.value || !search.active.value) return;
    search.configure({
      client: dav.session.value.client,
      path: dav.path.value,
      items: dav.items.value,
    });
  });

  watch(overlay, (mode) => {
    document.body.classList.toggle('settings-open', mode === 'settings');
  });

  watch(dav.error, (err) => {
    if (err) log.error(err);
  });

  watch(archive.error, (err) => {
    if (err) log.error(err);
  });
}
