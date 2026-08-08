<script setup lang="ts">
import { computed, inject, nextTick, onUnmounted, ref, watch } from 'vue';
import type { DavResource } from '@webdav-client/core';
import type { ServerRecord } from '../composables/useServersRegistry.js';
import { itemTagsKey } from '../composables/metaKeys.js';
import type { PinEntry } from '../composables/usePins.js';
import { usePointerReorder } from '../composables/usePointerReorder.js';
import {
  TAG_PALETTE,
  tagHex,
  type TagColor,
} from '../composables/useItemTags.js';
import type { TreeNode } from '../tree/types.js';
import { hostLabel } from '../composables/useServersRegistry.js';
import { serverColorHex } from '../composables/serverColors.js';
import { t, useI18n } from '../i18n/index.js';
import FolderTree from './FolderTree.vue';
import BrandCredit from './BrandCredit.vue';
import { measureMenu, placeAroundAnchor, placeAtPointer } from './menuPosition.js';
import {
  SETTINGS_CATEGORIES,
  type SettingsCategory,
} from './settingsCategories.js';

const { locale } = useI18n();
const itemTags = inject(itemTagsKey, null);

const props = defineProps<{
  connected: boolean;
  expanded: boolean;
  showingTree: boolean;
  treeRoots: TreeNode[];
  treeActivePath: string;
  treeRefreshing?: boolean;
  servers: ServerRecord[];
  activeServerId: string | null;
  pins?: PinEntry[];
  settingsOpen?: boolean;
  settingsCategory?: SettingsCategory;
  /** Browse-by-tag mode is active (highlight Tags in sidebar). */
  tagBrowseActive?: boolean;
  /** Hex of the active tag color while filtering. */
  tagBrowseColor?: string | null;
  /** Search mode — location is Search, not a server. */
  searchActive?: boolean;
  /** False on locked embeds without a DAV reverse proxy. */
  canAddServer?: boolean;
}>();

const emit = defineEmits<{
  home: [];
  openTree: [];
  closeTree: [];
  refreshTree: [];
  openPath: [path: string];
  toggleNode: [node: TreeNode];
  addServer: [];
  activateServer: [id: string];
  editServer: [id: string];
  removeServer: [id: string];
  reorderServers: [ids: string[]];
  reorderPins: [keys: string[]];
  openSettings: [];
  closeSettings: [];
  pickSettingsCategory: [id: SettingsCategory];
  openPin: [pin: PinEntry];
  unpin: [pin: PinEntry];
  pinQr: [item: DavResource];
  pinProperties: [pin: PinEntry];
  pickTagFilter: [color: TagColor];
  /** No servers yet — App should toast + nudge CONNECT DIALOG A. */
  needServer: [];
  treeDelete: [item: DavResource];
  treeRename: [item: DavResource];
  treeMove: [item: DavResource];
  treeCopy: [item: DavResource];
  treeCut: [item: DavResource];
  treeSelect: [item: DavResource];
  treeProperties: [item: DavResource];
  treeQr: [item: DavResource];
}>();

const serversListEl = ref<HTMLElement | null>(null);
const pinsListEl = ref<HTMLElement | null>(null);

usePointerReorder({
  listRef: serversListEl,
  rowSelector: '.sd-server-row',
  idAttr: 'data-server-id',
  handleSelector: '.sd-server-drag',
  onReorder: (ids) => emit('reorderServers', ids),
});

usePointerReorder({
  listRef: pinsListEl,
  rowSelector: '.sd-pin-row',
  idAttr: 'data-pin-key',
  handleSelector: '.sd-pin-drag',
  onReorder: (keys) => emit('reorderPins', keys),
  draggingClass: 'sd-pins-dragging',
  floatingClass: 'sd-pin-floating',
  placeholderClass: 'sd-pin-placeholder',
});

const menuId = ref<string | null>(null);
const pinMenu = ref<PinEntry | null>(null);
const tagsMenuOpen = ref(false);
const menuPos = ref({ top: 0, left: 0 });
const menuBtn = ref<HTMLButtonElement | null>(null);
const tagsBtn = ref<HTMLButtonElement | null>(null);
const menuEl = ref<HTMLElement | null>(null);
const pinMenuEl = ref<HTMLElement | null>(null);
const pinMenuBtn = ref<HTMLButtonElement | null>(null);
const tagsMenuEl = ref<HTMLElement | null>(null);
const pendingPointer = ref<{ x: number; y: number } | null>(null);

const pinMenuTag = computed(() => {
  if (!pinMenu.value || !itemTags) return null;
  void itemTags.revision.value;
  return itemTags.get(pinMenu.value.path, pinMenu.value.serverId);
});

watch(menuId, async (id) => {
  if (!id) {
    pendingPointer.value = null;
    return;
  }
  pinMenu.value = null;
  tagsMenuOpen.value = false;
  await nextTick();
  const { width, height } = measureMenu(menuEl.value, 180, 160);
  if (pendingPointer.value) {
    menuPos.value = placeAtPointer(
      pendingPointer.value.x,
      pendingPointer.value.y,
      width,
      height,
    );
    pendingPointer.value = null;
    return;
  }
  const el = menuBtn.value;
  if (!el) return;
  menuPos.value = placeAroundAnchor(el.getBoundingClientRect(), width, height);
});

watch(pinMenu, async (pin) => {
  if (!pin) {
    pendingPointer.value = null;
    return;
  }
  menuId.value = null;
  tagsMenuOpen.value = false;
  await nextTick();
  const { width, height } = measureMenu(pinMenuEl.value, 200, 220);
  if (pendingPointer.value) {
    menuPos.value = placeAtPointer(
      pendingPointer.value.x,
      pendingPointer.value.y,
      width,
      height,
    );
    pendingPointer.value = null;
    return;
  }
  const el = pinMenuBtn.value;
  if (!el) return;
  menuPos.value = placeAroundAnchor(el.getBoundingClientRect(), width, height);
});

watch(tagsMenuOpen, async (open) => {
  if (!open) return;
  menuId.value = null;
  pinMenu.value = null;
  await nextTick();
  const { width, height } = measureMenu(tagsMenuEl.value, 200, 260);
  const el = tagsBtn.value;
  if (el) {
    menuPos.value = placeAroundAnchor(el.getBoundingClientRect(), width, height);
  }
});

function onDoc(e: MouseEvent) {
  if ((e.target as HTMLElement).closest?.('.inline-menu, .sd-server-menu')) return;
  menuId.value = null;
  pinMenu.value = null;
  tagsMenuOpen.value = false;
}

watch(
  [menuId, pinMenu, tagsMenuOpen],
  ([serverId, pin, tags]) => {
    if (serverId || pin || tags) document.addEventListener('mousedown', onDoc);
    else document.removeEventListener('mousedown', onDoc);
  },
);

onUnmounted(() => document.removeEventListener('mousedown', onDoc));

function openMenu(id: string, btn: EventTarget | null) {
  pendingPointer.value = null;
  menuBtn.value = (btn as HTMLButtonElement) || null;
  menuId.value = menuId.value === id ? null : id;
}

function openMenuAt(id: string, clientX: number, clientY: number) {
  menuBtn.value = null;
  pendingPointer.value = { x: clientX, y: clientY };
  menuId.value = id;
}

function onServerContextMenu(e: MouseEvent, id: string) {
  e.preventDefault();
  e.stopPropagation();
  openMenuAt(id, e.clientX, e.clientY);
}

function openPinMenu(pin: PinEntry, btn: EventTarget | null) {
  pendingPointer.value = null;
  pinMenuBtn.value = (btn as HTMLButtonElement) || null;
  const same =
    pinMenu.value &&
    pinMenu.value.serverId === pin.serverId &&
    pinMenu.value.path === pin.path;
  pinMenu.value = same ? null : pin;
}

function onPinContextMenu(e: MouseEvent, pin: PinEntry) {
  e.preventDefault();
  e.stopPropagation();
  pinMenuBtn.value = null;
  pendingPointer.value = { x: e.clientX, y: e.clientY };
  pinMenu.value = pin;
}

function act(fn: () => void) {
  fn();
  menuId.value = null;
  pinMenu.value = null;
  tagsMenuOpen.value = false;
}

/** Folders / Tags / Add need at least one server — otherwise nudge CONNECT DIALOG A. */
function withServer(fn: () => void): boolean {
  if (props.servers.length) {
    fn();
    return true;
  }
  emit('needServer');
  return false;
}

function onTagsClick(e: MouseEvent) {
  if (!props.servers.length) {
    emit('needServer');
    return;
  }
  tagsBtn.value = e.currentTarget as HTMLButtonElement;
  tagsMenuOpen.value = !tagsMenuOpen.value;
}

function tagCount(color: TagColor): number {
  if (!itemTags) return 0;
  void itemTags.revision.value;
  return itemTags.countFor(
    color,
    props.servers.map((s) => s.id),
  );
}

function serverLabel(id: string): string {
  return props.servers.find((s) => s.id === id)?.label || id;
}

/** Server color on pins when more than one server is saved. */
const showPinServerDots = computed(() => props.servers.length > 1);

function pinServerColor(pin: PinEntry): string | null {
  const s = props.servers.find((x) => x.id === pin.serverId);
  return serverColorHex(s?.color);
}

function pinStorageKey(pin: PinEntry): string {
  return `${pin.serverId}\0${pin.path}`;
}

function onFoldersForServer(id: string) {
  act(() => {
    if (props.activeServerId !== id) emit('activateServer', id);
    emit('openTree');
  });
}

function pinAsResource(pin: PinEntry): DavResource {
  const path = pin.path.endsWith('/') ? pin.path : `${pin.path}/`;
  return {
    href: path,
    path,
    name: pin.name,
    isDir: true,
    size: null,
    mime: null,
    etag: null,
    modified: null,
    created: null,
    permissions: null,
    childCount: null,
    hasPreview: null,
    quotaAvailable: null,
    quotaUsed: null,
  };
}

function pinTagColor(pin: PinEntry): string | null {
  if (!itemTags) return null;
  void itemTags.revision.value;
  return tagHex(itemTags.get(pin.path, pin.serverId));
}

function setPinTag(color: TagColor | null) {
  if (!pinMenu.value) return;
  itemTags?.set(pinMenu.value.path, color, pinMenu.value.serverId);
}
</script>

<template>
  <aside
    class="wd-sidebar"
    :class="{
      'sidebar-expanded': expanded,
      'showing-tree': showingTree && !settingsOpen,
      'showing-settings': !!settingsOpen,
    }"
    :data-i18n="locale"
    aria-hidden="false"
  >
    <div class="sd-resize-handle" />
    <nav v-show="!settingsOpen" class="sd-nav">
      <div class="sd-nav-section sd-nav-builtin">
        <ul>
          <li>
            <button
              type="button"
              class="sd-nav-tree"
              data-icon="tree"
              @click="withServer(() => emit('openTree'))"
            >
              {{ t('Folders') }}
            </button>
          </li>
          <li>
            <button
              type="button"
              class="sd-nav-tags"
              :class="{
                active: tagBrowseActive,
                tagged: !!tagBrowseColor,
              }"
              data-icon="tag"
              data-no-drop
              :style="
                tagBrowseColor
                  ? { '--item-tag-color': tagBrowseColor }
                  : undefined
              "
              ref="tagsBtn"
              @click="onTagsClick"
            >
              {{ t('Tags') }}
            </button>
          </li>
        </ul>
      </div>
      <template v-if="pins?.length">
        <div
          class="sd-nav-sep"
          :class="{ 'sd-nav-hidden': !connected }"
          role="separator"
          aria-hidden="true"
        />
        <div
          class="sd-nav-section sd-nav-pins"
          :class="{ 'sd-nav-hidden': !connected }"
        >
          <ul
            ref="pinsListEl"
            class="sd-pins-list"
            role="list"
          >
            <li
              v-for="pin in pins || []"
              :key="pinStorageKey(pin)"
              class="sd-server-row sd-pin-row"
              :data-pin-key="pinStorageKey(pin)"
              @contextmenu="onPinContextMenu($event, pin)"
            >
              <span
                class="sd-pin-drag sd-server-drag"
                role="button"
                tabindex="-1"
                :aria-label="t('Reorder')"
                :title="t('Reorder')"
              >
                <span class="icon sm" data-icon="grip" aria-hidden="true" />
              </span>
              <div
                class="sd-server-item sd-nav-pin"
                :class="{ tagged: !!pinTagColor(pin) }"
                :style="
                  pinTagColor(pin)
                    ? { '--item-tag-color': pinTagColor(pin)! }
                    : undefined
                "
                :title="`${serverLabel(pin.serverId)} — ${pin.path}`"
                role="button"
                tabindex="0"
                @click="emit('openPin', pin)"
                @keydown.enter="emit('openPin', pin)"
              >
                <span
                  class="sd-server-icon-wrap"
                  :style="
                    showPinServerDots && pinServerColor(pin)
                      ? { '--server-color': pinServerColor(pin)! }
                      : undefined
                  "
                >
                  <span
                    class="sd-pin-icon sd-server-icon icon"
                    data-icon="folder"
                    aria-hidden="true"
                  />
                  <span
                    v-if="showPinServerDots && pinServerColor(pin)"
                    class="sd-server-color-dot"
                    aria-hidden="true"
                  />
                </span>
                <span class="sd-server-text">
                  <span class="sd-server-label">{{ pin.name }}</span>
                </span>
              </div>
              <button
                type="button"
                class="sd-server-menu preview-header-btn"
                :aria-label="t('Pin menu')"
                @click.stop="openPinMenu(pin, $event.currentTarget)"
              >
                <span class="icon sm" data-icon="more" aria-hidden="true" />
              </button>
            </li>
          </ul>
        </div>
      </template>
      <div
        class="sd-nav-sep sd-nav-sep-builtin"
        aria-hidden="true"
      />
      <div class="sd-nav-section sd-nav-external">
        <ul ref="serversListEl" class="sd-servers-list" role="list">
          <li v-if="!servers.length" class="sd-servers-empty">{{ t('No saved servers') }}</li>
          <li
            v-for="s in servers"
            :key="s.id"
            class="sd-server-row"
            :data-server-id="s.id"
            @contextmenu="onServerContextMenu($event, s.id)"
          >
            <span
              class="sd-server-drag"
              role="button"
              tabindex="-1"
              :aria-label="t('Reorder')"
              :title="t('Reorder')"
            >
              <span class="icon sm" data-icon="grip" aria-hidden="true" />
            </span>
            <div
              class="sd-server-item"
              :class="{
                active:
                  s.id === activeServerId &&
                  !tagBrowseActive &&
                  !searchActive,
              }"
              :data-server-id="s.id"
              :title="s.url"
              role="button"
              tabindex="0"
              @click="emit('activateServer', s.id)"
              @keydown.enter="emit('activateServer', s.id)"
            >
              <span
                class="sd-server-icon-wrap"
                :style="{ '--server-color': serverColorHex(s.color) || undefined }"
              >
                <span
                  class="sd-server-icon icon"
                  data-icon="server"
                  aria-hidden="true"
                />
                <span class="sd-server-color-dot" aria-hidden="true" />
              </span>
              <span class="sd-server-text">
                <span class="sd-server-label">{{ s.label }}</span>
                <span
                  v-if="s.label !== hostLabel(s.url)"
                  class="sd-server-host"
                >{{ hostLabel(s.url) }}</span>
              </span>
            </div>
            <button
              type="button"
              class="sd-server-menu preview-header-btn"
              :data-menu-id="s.id"
              :aria-label="t('Server menu')"
              @click.stop="openMenu(s.id, $event.currentTarget)"
            >
              <span class="icon sm" data-icon="more" aria-hidden="true" />
            </button>
          </li>
        </ul>
        <button
          v-if="canAddServer !== false"
          type="button"
          class="sd-servers-add sd-nav-add-btn"
          data-icon="server-add"
          @click="withServer(() => emit('addServer'))"
        >
          {{ t('Add server') }}
        </button>
      </div>
      <div class="sd-nav-sep sd-nav-sep-global" aria-hidden="true" />
      <div class="sd-nav-section sd-nav-global">
        <ul>
          <li>
            <button
              type="button"
              class="sd-nav-settings"
              data-icon="settings"
              @click="emit('openSettings')"
            >
              {{ t('Settings') }}
            </button>
          </li>
        </ul>
      </div>
    </nav>
    <div v-if="settingsOpen" class="sd-settings-container">
      <nav class="sd-nav sd-settings-nav" :aria-label="t('Settings')">
        <div class="sd-nav-section sd-settings-top">
          <ul>
            <li>
              <button
                type="button"
                class="sd-settings-back"
                data-icon="chevron-left"
                :title="t('Back')"
                :aria-label="t('Back')"
                @click="emit('closeSettings')"
              >
                {{ t('Back') }}
              </button>
            </li>
          </ul>
        </div>
        <div class="sd-nav-sep" aria-hidden="true" />
        <div class="sd-nav-section sd-settings-cats">
          <ul>
            <li v-for="cat in SETTINGS_CATEGORIES" :key="cat.id">
              <button
                type="button"
                class="sd-settings-cat"
                :class="{ active: settingsCategory === cat.id }"
                :data-icon="cat.icon"
                :title="t(cat.labelKey)"
                @click="emit('pickSettingsCategory', cat.id)"
              >
                {{ t(cat.labelKey) }}
              </button>
            </li>
          </ul>
        </div>
      </nav>
      <BrandCredit variant="rail" />
    </div>
    <div v-if="showingTree && connected && !settingsOpen" class="sd-tree-container">
      <div class="sd-nav-section sd-tree-top">
        <div class="sd-tree-actions">
          <button
            type="button"
            class="sd-tree-back"
            data-icon="chevron-left"
            :title="t('Back')"
            :aria-label="t('Back')"
            @click="emit('closeTree')"
          >
            {{ t('Back') }}
          </button>
          <button
            type="button"
            class="sd-tree-refresh"
            data-icon="refresh"
            :class="{ 'nav-loading': treeRefreshing }"
            :disabled="treeRefreshing"
            :title="t('Refresh')"
            :aria-label="t('Refresh')"
            @click="emit('refreshTree')"
          />
        </div>
      </div>
      <div class="sd-nav-sep" aria-hidden="true" />
      <FolderTree
        :roots="treeRoots"
        :active-path="treeActivePath"
        @open="emit('openPath', $event)"
        @toggle="emit('toggleNode', $event)"
        @delete="emit('treeDelete', $event)"
        @rename="emit('treeRename', $event)"
        @move="emit('treeMove', $event)"
        @copy="emit('treeCopy', $event)"
        @cut="emit('treeCut', $event)"
        @select="emit('treeSelect', $event)"
        @properties="emit('treeProperties', $event)"
        @qr="emit('treeQr', $event)"
      />
    </div>

    <Teleport to="body">
      <div
        v-if="menuId"
        ref="menuEl"
        class="inline-menu open"
        :style="{ position: 'fixed', top: `${menuPos.top}px`, left: `${menuPos.left}px`, zIndex: 4000 }"
        role="menu"
        @mousedown.stop
      >
        <ul>
          <li
            v-if="connected"
            data-icon="tree"
            @click="onFoldersForServer(menuId!)"
          >
            {{ t('Folders') }}
          </li>
          <li data-icon="settings" @click="act(() => emit('editServer', menuId!))">
            {{ t('Settings') }}
          </li>
          <template v-if="!servers.find((s) => s.id === menuId)?.locked">
            <li class="menu-separator" />
            <li data-icon="delete" @click="act(() => emit('removeServer', menuId!))">
              {{ t('Remove server') }}
            </li>
          </template>
        </ul>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="pinMenu"
        ref="pinMenuEl"
        class="inline-menu open"
        :style="{ position: 'fixed', top: `${menuPos.top}px`, left: `${menuPos.left}px`, zIndex: 4000 }"
        role="menu"
        @mousedown.stop
      >
        <ul>
          <li
            data-icon="folder"
            tabindex="0"
            @click="act(() => emit('unpin', pinMenu!))"
          >
            {{ t('Unpin folder') }}
          </li>
          <li
            data-icon="qr-code"
            tabindex="0"
            @click="act(() => emit('pinQr', pinAsResource(pinMenu!)))"
          >
            {{ t('QR Code') }}
          </li>
          <li class="menu-tags" @click.stop>
            <span class="menu-tags-label">{{ t('Tag') }}</span>
            <div class="menu-tags-swatches" role="group" :aria-label="t('Tag')">
              <button
                v-for="sw in TAG_PALETTE"
                :key="sw.id"
                type="button"
                class="menu-tag-swatch"
                :class="{ active: pinMenuTag === sw.id }"
                :style="{ '--tag-color': sw.hex }"
                :title="t(sw.labelKey)"
                :aria-label="t(sw.labelKey)"
                @click="act(() => setPinTag(sw.id))"
              />
              <button
                type="button"
                class="menu-tag-swatch menu-tag-none"
                :class="{ active: !pinMenuTag }"
                :title="t('None')"
                :aria-label="t('None')"
                @click="act(() => setPinTag(null))"
              />
            </div>
          </li>
          <li
            data-icon="info"
            tabindex="0"
            @click="act(() => emit('pinProperties', pinMenu!))"
          >
            {{ t('Properties') }}
          </li>
        </ul>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="tagsMenuOpen"
        ref="tagsMenuEl"
        class="inline-menu open"
        data-tag-browse="true"
        :style="{ position: 'fixed', top: `${menuPos.top}px`, left: `${menuPos.left}px`, zIndex: 4000 }"
        role="menu"
        @mousedown.stop
      >
        <ul>
          <li
            v-for="sw in TAG_PALETTE"
            :key="sw.id"
            class="sd-tag-filter-item"
            tabindex="0"
            @click="act(() => emit('pickTagFilter', sw.id))"
          >
            <span
              class="sd-tag-filter-dot"
              :style="{ background: sw.hex }"
              aria-hidden="true"
            />
            <span class="sd-tag-filter-label">{{ t(sw.labelKey) }}</span>
            <span v-if="tagCount(sw.id)" class="sd-tag-filter-count">{{ tagCount(sw.id) }}</span>
          </li>
        </ul>
      </div>
    </Teleport>
  </aside>
</template>
