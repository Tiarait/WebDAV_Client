<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue';
import { canMethod } from '../dav/capabilities.js';
import { t, useI18n } from '../i18n/index.js';
import { pathAncestors } from '../format/pathAncestors.js';
import type { SortDir, SortOrder } from '../composables/useListingSort.js';
import SearchToolbar from './SearchToolbar.vue';
import SelectionToolbar from './SelectionToolbar.vue';
import {
  measureMenu,
  placeAroundAnchor,
  placeAtPointer,
  placeSubmenu,
} from './menuPosition.js';
import type { ViewMode, ViewSize } from './viewMode.js';

const { locale } = useI18n();

type SubId = 'sort' | 'view' | 'create' | null;

const props = defineProps<{
  path: string;
  busy: boolean;
  viewMode: ViewMode;
  viewSize: ViewSize;
  selectionCount: number;
  selectionHasFiles: boolean;
  /** Multi-select chrome (false for single highlight in double-click mode). */
  selectionActive?: boolean;
  searchActive: boolean;
  searchQuery: string;
  searchScope: 'current' | 'all';
  searching: boolean;
  hasClipboard: boolean;
  archiveOpen?: boolean;
  sortOrder: SortOrder;
  sortDir: SortDir;
  /** Dual-pane: show cloud button to pick this pane’s server. */
  showServerPicker?: boolean;
  servers?: { id: string; label: string; color?: string | null }[];
  serverId?: string | null;
  canGoBack?: boolean;
  canGoForward?: boolean;
}>();

const emit = defineEmits<{
  home: [];
  back: [];
  forward: [];
  refresh: [];
  setView: [mode: ViewMode];
  setViewSize: [size: ViewSize];
  mkdir: [];
  mkfile: [];
  openUpload: [];
  paste: [];
  openSearch: [];
  closeArchive: [];
  open: [path: string];
  setSort: [order: SortOrder];
  selDownload: [];
  selMove: [];
  selCopy: [];
  selCut: [];
  selDelete: [];
  selSelectAll: [];
  selClear: [];
  selProperties: [];
  folderProperties: [];
  folderQr: [];
  downloadAll: [];
  'update:searchQuery': [value: string];
  searchToggleScope: [];
  searchStop: [];
  searchCancel: [];
  pickServer: [id: string];
}>();

const menuOpen = ref(false);
const pathMenuOpen = ref(false);
const createMenuOpen = ref(false);
const serverMenuOpen = ref(false);
const subId = ref<SubId>(null);
const moreRef = ref<HTMLButtonElement | null>(null);
const pathRef = ref<HTMLButtonElement | null>(null);
const createRef = ref<HTMLButtonElement | null>(null);
const serverRef = ref<HTMLButtonElement | null>(null);
const menuRef = ref<HTMLElement | null>(null);
const pathMenuRef = ref<HTMLElement | null>(null);
const createMenuRef = ref<HTMLElement | null>(null);
const serverMenuRef = ref<HTMLElement | null>(null);
const subMenuRef = ref<HTMLElement | null>(null);
const subAnchorRef = ref<HTMLElement | null>(null);
const menuPos = ref({ top: 0, left: 0 });
const pathMenuPos = ref({ top: 0, left: 0 });
const createMenuPos = ref({ top: 0, left: 0 });
const serverMenuPos = ref({ top: 0, left: 0 });
const subPos = ref({ top: 0, left: 0 });
/** When set, more-menu opens at cursor (empty-area contextmenu) instead of under ⋯. */
const explicitMenuPos = ref<{ x: number; y: number } | null>(null);
const searchBarRef = ref<{ focus: () => void } | null>(null);

const ancestors = computed(() => pathAncestors(props.path));
const canOpenPathMenu = computed(
  () =>
    props.path.startsWith('/') &&
    ancestors.value.length > 1 &&
    !props.archiveOpen,
);
const canUpload = computed(() => canMethod('PUT'));
const canGet = computed(() => canMethod('GET'));
const canPaste = computed(
  () => props.hasClipboard && (canMethod('COPY') || canMethod('MOVE')),
);
const showCreate = computed(() => !props.archiveOpen);
/** True while more-menu was opened from empty listing (not toolbar ⋯). */
const fromSurface = computed(() => explicitMenuPos.value != null);

function cleanupMenuChrome() {
  document.body.classList.remove('menu');
  document.querySelectorAll('.wd-toolbar').forEach((el) => el.classList.remove('menu-active'));
}

async function positionFromEl(
  el: HTMLElement | null,
  pos: typeof menuPos,
  alignRight: boolean,
  menuEl?: HTMLElement | null,
) {
  await nextTick();
  if (!el) return;
  const r = el.getBoundingClientRect();
  const { width, height } = measureMenu(menuEl ?? null, 200, 220);
  pos.value = placeAroundAnchor(r, width, height, {
    align: alignRight ? 'right' : 'left',
  });
  document.body.classList.add('menu');
  el.closest('.wd-toolbar')?.classList.add('menu-active');
}

async function positionSub() {
  await nextTick();
  const anchor = subAnchorRef.value;
  if (!anchor) return;
  const r = anchor.getBoundingClientRect();
  const { width, height } = measureMenu(subMenuRef.value, 180, 240);
  subPos.value = placeSubmenu(r, width, height);
}

watch(menuOpen, async (open) => {
  subId.value = null;
  if (!open) {
    explicitMenuPos.value = null;
    if (!pathMenuOpen.value && !createMenuOpen.value && !serverMenuOpen.value) {
      cleanupMenuChrome();
    }
    return;
  }
  pathMenuOpen.value = false;
  createMenuOpen.value = false;
  serverMenuOpen.value = false;
  const at = explicitMenuPos.value;
  if (at) {
    await nextTick();
    const { width, height } = measureMenu(menuRef.value, 200, 220);
    menuPos.value = placeAtPointer(at.x, at.y, width, height);
    document.body.classList.add('menu');
    // Listing empty-area open — do not highlight the toolbar.
    return;
  }
  await positionFromEl(moreRef.value, menuPos, true, menuRef.value);
});

watch(pathMenuOpen, async (open) => {
  if (!open) {
    if (!menuOpen.value && !createMenuOpen.value && !serverMenuOpen.value) {
      cleanupMenuChrome();
    }
    return;
  }
  menuOpen.value = false;
  createMenuOpen.value = false;
  serverMenuOpen.value = false;
  subId.value = null;
  await positionFromEl(pathRef.value, pathMenuPos, false, pathMenuRef.value);
});

watch(createMenuOpen, async (open) => {
  if (!open) {
    if (!menuOpen.value && !pathMenuOpen.value && !serverMenuOpen.value) {
      cleanupMenuChrome();
    }
    return;
  }
  menuOpen.value = false;
  pathMenuOpen.value = false;
  serverMenuOpen.value = false;
  subId.value = null;
  await positionFromEl(createRef.value, createMenuPos, true, createMenuRef.value);
});

watch(serverMenuOpen, async (open) => {
  if (!open) {
    if (!menuOpen.value && !pathMenuOpen.value && !createMenuOpen.value) {
      cleanupMenuChrome();
    }
    return;
  }
  menuOpen.value = false;
  pathMenuOpen.value = false;
  createMenuOpen.value = false;
  subId.value = null;
  await positionFromEl(serverRef.value, serverMenuPos, false, serverMenuRef.value);
});

watch(subId, async (id) => {
  if (id) await positionSub();
});

function onDoc(e: MouseEvent) {
  const tEl = e.target as HTMLElement;
  if (tEl.closest?.('.inline-menu, .tb-more, .tb-path, .tb-new, .tb-server')) return;
  closeAll();
}

function onClosePopovers() {
  closeAll();
}

watch([menuOpen, pathMenuOpen, createMenuOpen, serverMenuOpen], ([m, p, c, s]) => {
  if (m || p || c || s) {
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('wd-close-popovers', onClosePopovers);
  } else {
    document.removeEventListener('mousedown', onDoc);
    window.removeEventListener('wd-close-popovers', onClosePopovers);
  }
});

onUnmounted(() => {
  document.removeEventListener('mousedown', onDoc);
  window.removeEventListener('wd-close-popovers', onClosePopovers);
  cleanupMenuChrome();
});

function closeAll() {
  menuOpen.value = false;
  pathMenuOpen.value = false;
  createMenuOpen.value = false;
  serverMenuOpen.value = false;
  subId.value = null;
}

function openSub(id: SubId, el: EventTarget | null) {
  subAnchorRef.value = (el as HTMLElement) || null;
  subId.value = id;
}

/** Pred: right-click empty listing → same menu as toolbar ⋯, anchored at cursor. */
function openMoreAt(clientX: number, clientY: number) {
  explicitMenuPos.value = { x: clientX, y: clientY };
  if (menuOpen.value) {
    void nextTick().then(() => {
      const { width, height } = measureMenu(menuRef.value, 200, 220);
      menuPos.value = placeAtPointer(clientX, clientY, width, height);
    });
    document.body.classList.add('menu');
    document.querySelectorAll('.wd-toolbar').forEach((el) => el.classList.remove('menu-active'));
  } else {
    window.dispatchEvent(new CustomEvent('wd-close-popovers'));
    menuOpen.value = true;
  }
}

defineExpose({ openMoreAt });

function onPathClick() {
  if (!canOpenPathMenu.value) return;
  pathMenuOpen.value = !pathMenuOpen.value;
}

function toggleMoreMenu() {
  if (!menuOpen.value) {
    window.dispatchEvent(new CustomEvent('wd-close-popovers'));
  }
  menuOpen.value = !menuOpen.value;
  explicitMenuPos.value = null;
}

function toggleServerMenu() {
  if (!serverMenuOpen.value) {
    window.dispatchEvent(new CustomEvent('wd-close-popovers'));
  }
  serverMenuOpen.value = !serverMenuOpen.value;
}

function pickServer(id: string) {
  closeAll();
  emit('pickServer', id);
}

function pickAncestor(path: string) {
  closeAll();
  emit('open', path);
}

function pickSort(order: SortOrder) {
  closeAll();
  emit('setSort', order);
}

function pickView(mode: ViewMode) {
  closeAll();
  emit('setView', mode);
}

function pickViewSize(size: ViewSize) {
  closeAll();
  emit('setViewSize', size);
}

function sortMark(order: SortOrder): string {
  if (props.sortOrder !== order) return '';
  return props.sortDir === 'desc' ? ' ↓' : ' ↑';
}

watch(
  () => props.searchActive,
  async (active) => {
    if (!active) return;
    await nextTick();
    searchBarRef.value?.focus();
  },
);
</script>

<template>
  <div
    class="wd-toolbar"
    :data-i18n="locale"
    :class="{
      'selection-active': selectionActive,
      'search-active': searchActive,
    }"
  >
    <div class="tb-left">
      <button
        type="button"
        class="tb-btn tb-back"
        data-icon="chevron-left"
        :aria-label="t('Back')"
        :title="t('Back')"
        :disabled="busy || !canGoBack"
        @click="emit('back')"
      />
      <button
        type="button"
        class="tb-btn tb-forward"
        data-icon="chevron-right"
        :aria-label="t('Forward')"
        :title="t('Forward')"
        :disabled="busy || !canGoForward"
        @click="emit('forward')"
      />
      <button
        type="button"
        class="tb-btn tb-home"
        data-icon="home"
        :aria-label="t('Home')"
        :disabled="busy"
        @click="emit('home')"
      />
      <button
        v-if="showServerPicker"
        ref="serverRef"
        type="button"
        class="tb-btn tb-server"
        data-icon="server"
        :aria-label="t('Switch server')"
        :title="t('Switch server')"
        :disabled="busy"
        :aria-expanded="serverMenuOpen"
        aria-haspopup="menu"
        @click="toggleServerMenu"
      />
      <button
        type="button"
        class="tb-btn tb-refresh"
        data-icon="refresh"
        :aria-label="t('Refresh')"
        :disabled="busy"
        @click="emit('refresh')"
      />
      <button
        ref="pathRef"
        type="button"
        class="tb-path"
        :aria-label="t('Path')"
        :title="path"
        @click="onPathClick"
      >
        {{ path }}
      </button>
    </div>
    <div class="tb-right">
      <button
        v-if="!archiveOpen"
        type="button"
        class="tb-btn tb-search"
        data-icon="search"
        :aria-label="t('Search')"
        :disabled="busy"
        @click="emit('openSearch')"
      />
      <button
        v-if="!archiveOpen && canUpload"
        type="button"
        class="tb-btn tb-upload"
        data-icon="upload"
        :aria-label="t('Upload')"
        :disabled="busy"
        @click="emit('openUpload')"
      />
      <button
        v-if="showCreate"
        ref="createRef"
        type="button"
        class="tb-btn tb-new"
        data-icon="new"
        :aria-label="t('New')"
        :disabled="busy"
        @click="createMenuOpen = !createMenuOpen"
      />
      <button
        ref="moreRef"
        type="button"
        class="tb-btn tb-more"
        data-icon="more"
        :aria-label="t('More')"
        :disabled="busy"
        @click="toggleMoreMenu"
      >
        <span v-if="hasClipboard" class="tb-more-dot" aria-hidden="true" />
      </button>
    </div>
    <SelectionToolbar
      :count="selectionCount"
      :has-files="selectionHasFiles"
      @download="emit('selDownload')"
      @copy="emit('selCopy')"
      @cut="emit('selCut')"
      @move="emit('selMove')"
      @delete="emit('selDelete')"
      @select-all="emit('selSelectAll')"
      @clear="emit('selClear')"
      @properties="emit('selProperties')"
    />
    <SearchToolbar
      ref="searchBarRef"
      :query="searchQuery"
      :scope="searchScope"
      :searching="searching"
      @update:query="emit('update:searchQuery', $event)"
      @toggle-scope="emit('searchToggleScope')"
      @stop="emit('searchStop')"
      @cancel="emit('searchCancel')"
    />
  </div>

  <Teleport to="body">
    <div
      v-if="pathMenuOpen"
      ref="pathMenuRef"
      class="inline-menu open"
      :data-i18n="locale"
      :style="{ position: 'fixed', top: `${pathMenuPos.top}px`, left: `${pathMenuPos.left}px` }"
      role="menu"
    >
      <ul>
        <li
          v-for="a in ancestors"
          :key="a.path"
          data-icon="link"
          @click="pickAncestor(a.path)"
        >
          {{ a.label }}
        </li>
      </ul>
    </div>
  </Teleport>

  <Teleport to="body">
    <div
      v-if="serverMenuOpen"
      ref="serverMenuRef"
      class="inline-menu open tb-server-menu"
      :data-i18n="locale"
      :style="{ position: 'fixed', top: `${serverMenuPos.top}px`, left: `${serverMenuPos.left}px` }"
      role="menu"
    >
      <ul>
        <li
          v-for="s in servers || []"
          :key="s.id"
          data-icon="server"
          :class="{ selected: s.id === serverId }"
          :style="s.color ? { '--server-color': s.color } : undefined"
          @click="pickServer(s.id)"
        >
          {{ s.label }}
        </li>
      </ul>
    </div>
  </Teleport>

  <Teleport to="body">
    <div
      v-if="createMenuOpen"
      ref="createMenuRef"
      class="inline-menu open"
      :data-i18n="locale"
      :style="{ position: 'fixed', top: `${createMenuPos.top}px`, left: `${createMenuPos.left}px` }"
      role="menu"
    >
      <ul>
        <li
          data-icon="mkfile"
          @click="
            closeAll();
            emit('mkfile');
          "
        >
          {{ t('New file') }}
        </li>
        <li
          data-icon="mkdir"
          @click="
            closeAll();
            emit('mkdir');
          "
        >
          {{ t('New folder') }}
        </li>
      </ul>
    </div>
  </Teleport>

  <Teleport to="body">
    <div
      v-if="menuOpen"
      ref="menuRef"
      class="inline-menu open"
      :data-i18n="locale"
      :style="{ position: 'fixed', top: `${menuPos.top}px`, left: `${menuPos.left}px` }"
      role="menu"
    >
      <ul>
        <template v-if="!archiveOpen && fromSurface">
          <li class="menu-toolbar" @mouseenter="subId = null">
            <div class="menu-toolbar-inner">
              <button
                v-if="canUpload"
                type="button"
                class="menu-toolbar-btn"
                data-icon="upload"
                :aria-label="t('Upload')"
                :title="t('Upload')"
                @click="
                  closeAll();
                  emit('openUpload');
                "
              />
              <button
                type="button"
                class="menu-toolbar-btn"
                data-icon="qr-code"
                :aria-label="t('QR Code')"
                :title="t('QR Code')"
                @click="
                  closeAll();
                  emit('folderQr');
                "
              />
              <button
                type="button"
                class="menu-toolbar-btn"
                data-icon="select-all"
                :aria-label="t('Select all')"
                :title="t('Select all')"
                @click="
                  closeAll();
                  emit('selSelectAll');
                "
              />
              <button
                v-if="canGet"
                type="button"
                class="menu-toolbar-btn"
                data-icon="download"
                :aria-label="t('Download all files')"
                :title="t('Download all files')"
                @click="
                  closeAll();
                  emit('downloadAll');
                "
              />
            </div>
          </li>
          <li class="menu-separator" />
          <li
            v-if="showCreate"
            class="has-sub"
            data-icon="new"
            @mouseenter="openSub('create', $event.currentTarget)"
            @click.stop="openSub('create', $event.currentTarget)"
          >
            {{ t('New') }}
          </li>
        </template>
        <template v-if="!archiveOpen">
          <li
            v-if="canPaste"
            data-icon="paste-here"
            @mouseenter="subId = null"
            @click="
              closeAll();
              emit('paste');
            "
          >
            {{ t('Paste here') }}
            <span v-if="hasClipboard" class="tb-more-dot menu-item-dot" aria-hidden="true" />
          </li>
          <li
            v-if="!fromSurface"
            data-icon="select-all"
            @mouseenter="subId = null"
            @click="
              closeAll();
              emit('selSelectAll');
            "
          >
            {{ t('Select all') }}
          </li>
        </template>
        <li
          class="has-sub"
          data-icon="sort"
          @mouseenter="openSub('sort', $event.currentTarget)"
          @click.stop="openSub('sort', $event.currentTarget)"
        >
          {{ t('Sort') }}
        </li>
        <li
          class="has-sub"
          data-icon="toggle-view"
          @mouseenter="openSub('view', $event.currentTarget)"
          @click.stop="openSub('view', $event.currentTarget)"
        >
          {{ t('View') }}
        </li>
        <li
          v-if="!archiveOpen && canGet && !fromSurface"
          data-icon="download"
          @mouseenter="subId = null"
          @click="
            closeAll();
            emit('downloadAll');
          "
        >
          {{ t('Download all files') }}
        </li>
        <li
          v-if="archiveOpen"
          data-icon="close"
          @mouseenter="subId = null"
          @click="
            closeAll();
            emit('closeArchive');
          "
        >
          {{ t('Close') }}
        </li>
        <li v-if="!archiveOpen" class="menu-separator" />
        <li
          v-if="!archiveOpen"
          data-icon="info"
          @mouseenter="subId = null"
          @click="
            closeAll();
            emit('folderProperties');
          "
        >
          {{ t('Properties') }}
        </li>
      </ul>
    </div>
  </Teleport>

  <Teleport to="body">
    <div
      v-if="menuOpen && subId"
      ref="subMenuRef"
      class="inline-menu submenu open"
      :data-i18n="locale"
      :style="{ position: 'fixed', top: `${subPos.top}px`, left: `${subPos.left}px` }"
      role="menu"
    >
      <ul v-if="subId === 'create'">
        <li
          data-icon="mkfile"
          @click="
            closeAll();
            emit('mkfile');
          "
        >
          {{ t('New file') }}
        </li>
        <li
          data-icon="mkdir"
          @click="
            closeAll();
            emit('mkdir');
          "
        >
          {{ t('New folder') }}
        </li>
      </ul>
      <ul v-else-if="subId === 'sort'">
        <li
          data-icon="sort-name"
          :class="{ selected: sortOrder === 'name' }"
          @click="pickSort('name')"
        >
          {{ t('Name') }}{{ sortMark('name') }}
        </li>
        <li
          data-icon="sort-date"
          :class="{ selected: sortOrder === 'date' }"
          @click="pickSort('date')"
        >
          {{ t('Date') }}{{ sortMark('date') }}
        </li>
        <li
          data-icon="sort-size"
          :class="{ selected: sortOrder === 'size' }"
          @click="pickSort('size')"
        >
          {{ t('Size') }}{{ sortMark('size') }}
        </li>
      </ul>
      <ul v-else-if="subId === 'view'">
        <li
          data-icon="toggle-view-grid"
          :class="{ selected: viewMode === 'grid' }"
          @click="pickView('grid')"
        >
          {{ t('Grid view') }}
        </li>
        <li
          data-icon="toggle-view-list"
          :class="{ selected: viewMode === 'list' }"
          @click="pickView('list')"
        >
          {{ t('List view') }}
        </li>
        <li class="menu-separator" />
        <li
          data-icon="view-size-s"
          :class="{ selected: viewSize === 'S' }"
          @click="pickViewSize('S')"
        >
          {{ t('Small') }}
        </li>
        <li
          data-icon="view-size-l"
          :class="{ selected: viewSize === 'L' }"
          @click="pickViewSize('L')"
        >
          {{ t('Medium') }}
        </li>
        <li
          data-icon="view-size-xl"
          :class="{ selected: viewSize === 'XL' }"
          @click="pickViewSize('XL')"
        >
          {{ t('Large') }}
        </li>
      </ul>
    </div>
  </Teleport>
</template>

<style scoped>
.menu-item-dot {
  position: absolute;
  top: 6px;
  right: 10px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #e11;
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.9);
  pointer-events: none;
}
</style>
