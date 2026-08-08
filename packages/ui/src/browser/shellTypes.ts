import type { DavClient, DavResource } from '@webdav-client/core';
import type { DropTargetInfo } from '../composables/useDragTransfer.js';
import type { AppPrefs, FileOpenAction } from '../composables/useAppPrefs.js';
import type {
  ColorKey,
  OpacityKey,
  ThemePalette,
} from '../composables/usePalette.js';
import type { TransferPlanState } from '../composables/shell/useFileActions.js';
import type { FolderPropsState } from '../composables/shell/useItemExtras.js';
import type { SortDir, SortOrder } from '../composables/useListingSort.js';
import type { ServerRecord } from '../composables/useServersRegistry.js';
import type { UploadRow } from '../composables/useUploadQueue.js';
import type { ActionRequest, ConfirmRequest, PromptRequest } from '../dialogs/types.js';
import type { Locale } from '../i18n/index.js';
import type { TreeNode } from '../tree/types.js';
import type { SettingsCategory } from './settingsCategories.js';

export interface ShellEditorConflict {
  yours: string;
  theirs: string;
  theirsEtag: string | null;
  path: string;
  name: string;
}

export interface ShellTextEditorProps {
  open: boolean;
  item: DavResource | null;
  text: string;
  dirty: boolean;
  loading: boolean;
  saving: boolean;
  error: string | null;
  byteSize?: number;
  perfMode?: boolean;
  fromDraft?: boolean;
  /** 412 / manual compare — yours vs server. */
  conflict?: ShellEditorConflict | null;
}

export interface ShellUploadsProps {
  visible: boolean;
  collapsed: boolean;
  rows: UploadRow[];
  busy: boolean;
  canceling: boolean;
  /** Incremented when toolbar asks to open the dock fully expanded. */
  expandRequest?: number;
}

export interface ShellDownloadsProps {
  visible: boolean;
  collapsed: boolean;
  rows: import('../composables/useDownloadQueue.js').DownloadRow[];
  busy: boolean;
  canceling: boolean;
}

/** Chrome + listing (Topbar / Sidebar / Toolbar / Listing / Connect). */
export interface ShellChromeProps {
  title: string;
  subtitle: string;
  connected: boolean;
  /** Bootstrapping last server — hide connect form to avoid flash. */
  sessionRestoring?: boolean;
  path: string;
  items: DavResource[];
  parentPath: string | null;
  busy: boolean;
  error: string | null;
  theme: 'light' | 'dark';
  presetUrl: string;
  presetUser: string;
  presetLabel: string;
  presetColor?: import('../composables/serverColors.js').ServerColor | null;
  takenColors?: import('../composables/serverColors.js').ServerColor[];
  connectHeading: string;
  hamburgerOpen: boolean;
  sidebarExpanded: boolean;
  showingTree: boolean;
  treeRoots: TreeNode[];
  treeActivePath: string;
  archiveOpen: boolean;
  sortOrder: SortOrder;
  sortDir: SortDir;
  selectionCount: number;
  selectionHasFiles: boolean;
  selectionActive: boolean;
  isSelected: (item: DavResource) => boolean;
  searchActive: boolean;
  searchQuery: string;
  searchScope: 'current' | 'all';
  searching: boolean;
  hasClipboard: boolean;
  listingParentPath: string | null;
  servers: ServerRecord[];
  activeServerId: string | null;
  pins?: import('../composables/usePins.js').PinEntry[];
  /** Sidebar Tags highlight while browsing by tag. */
  tagBrowseActive?: boolean;
  tagBrowseColor?: string | null;
  tagBrowseServerColorFor?: ((item: DavResource) => string | null) | null;
  treeRefreshing?: boolean;
  connectPanel?: {
    open: boolean;
    mode: 'add' | 'edit';
    serverId: string | null;
  };
  /** Settings mode: category pane in content, tabs in Sidebar. */
  overlay: 'none' | 'settings';
  settingsCategory: SettingsCategory;
  settingsPalette: ThemePalette;
  settingsActivePresetId: string | null;
  settingsOpacity: Record<OpacityKey, number>;
  prefs: AppPrefs;
  davClient: DavClient | null;
  qrOpen?: boolean;
  qrUrl?: string;
  qrFilename?: string;
  marqueeRect: { left: number; top: number; width: number; height: number } | null;
  dragActive: boolean;
  dragEntries: DavResource[];
  dragPointer: { x: number; y: number };
  dropTarget: DropTargetInfo | null;
  dropInvalid: boolean;
  /** OS file drag is hovering the window — show expanded transfer dock. */
  osDropHover?: boolean;
  uploads: ShellUploadsProps;
  downloads: ShellDownloadsProps;
  relocate: {
    open: boolean;
    mode: 'move' | 'copy';
    items: DavResource[];
  };
  transferPlan: TransferPlanState;
  folderProps: FolderPropsState;
  textEditor: ShellTextEditorProps;
  preview: { open: boolean; item: DavResource | null };
  previewBlobLoader?: ((item: DavResource) => Promise<Blob>) | null;
  prompt: { open: boolean; request: PromptRequest | null };
  confirm: { open: boolean; request: ConfirmRequest | null };
  action: { open: boolean; request: ActionRequest | null };
  toastMessage: string | null;
  toastKind: import('../composables/useToast.js').ToastKind;
  toastVisible: boolean;
  toastId: number;
}

/** Sheets, dialogs, upload panel, drag chrome (no Settings — lives in Shell content). */
export interface ShellOverlayProps {
  path: string;
  items: DavResource[];
  davClient: DavClient | null;
  /** Client for the open preview item (may be secondary-pane server). */
  previewClient?: DavClient | null;
  /** Sibling listing for preview ←/→ (pane that owns the previewed file). */
  previewItems?: DavResource[];
  relocate: {
    open: boolean;
    mode: 'move' | 'copy';
    items: DavResource[];
  };
  transferPlan: TransferPlanState;
  folderProps: FolderPropsState;
  textEditor: ShellTextEditorProps;
  preview: { open: boolean; item: DavResource | null };
  previewBlobLoader?: ((item: DavResource) => Promise<Blob>) | null;
  prompt: { open: boolean; request: PromptRequest | null };
  confirm: { open: boolean; request: ConfirmRequest | null };
  action: { open: boolean; request: ActionRequest | null };
  toastMessage: string | null;
  toastKind: import('../composables/useToast.js').ToastKind;
  toastVisible: boolean;
  toastId: number;
  theme: 'light' | 'dark';
  marqueeRect: { left: number; top: number; width: number; height: number } | null;
  dragActive: boolean;
  dragEntries: DavResource[];
  dragPointer: { x: number; y: number };
  dropTarget: DropTargetInfo | null;
  dropInvalid: boolean;
  uploads: ShellUploadsProps;
  downloads: ShellDownloadsProps;
}

export interface ShellProps extends ShellChromeProps {}

export interface ShellOverlayEmits {
  relocateCancel: [];
  relocateApply: [payload: { destFolder: string; mode: 'move' | 'copy' }];
  transferPlanCancel: [];
  transferPlanApply: [payload: { mode: 'move' | 'copy'; entries: DavResource[] }];
  propertiesClose: [];
  propertiesNavigate: [item: DavResource];
  editorClose: [];
  editorSave: [];
  editorReload: [];
  editorCompare: [];
  editorConflictCancel: [];
  editorConflictOverwrite: [];
  editorConflictServer: [];
  'update:editorText': [value: string];
  previewClose: [];
  previewDownload: [item: DavResource];
  previewOpenLocal: [payload: { item: DavResource; blob: Blob }];
  previewNavigate: [item: DavResource];
  previewEdit: [item: DavResource];
  previewDelete: [item: DavResource];
  previewRename: [item: DavResource];
  previewMove: [item: DavResource];
  previewCopy: [item: DavResource];
  previewCut: [item: DavResource];
  previewProperties: [item: DavResource];
  previewQr: [item: DavResource];
  previewBrowseArchive: [item: DavResource];
  promptCancel: [];
  promptSubmit: [value: string];
  confirmCancel: [];
  confirmOk: [];
  actionCancel: [];
  actionPick: [id: string];
  transferClose: [];
  transferCancelAll: [];
  transferClearFinished: [];
  uploadPickFiles: [];
  uploadPickFolder: [];
  transferCancelOne: [payload: { kind: 'upload' | 'download'; id: string }];
  transferRemoveOne: [payload: { kind: 'upload' | 'download'; id: string }];
  transferRetry: [payload: { kind: 'upload' | 'download'; id: string }];
  transferShowError: [payload: { kind: 'upload' | 'download'; id: string; error: string }];
  toastClose: [];
}

/** Full Shell event map (chrome + overlays). Flat interface — Vue defineEmits cannot resolve intersections. */
export interface ShellEmits extends ShellOverlayEmits {
  toggleMenu: [];
  closeMobile: [];
  disconnect: [];
  connect: [
    payload: {
      url: string;
      username: string;
      password: string;
      label: string;
      color?: import('../composables/serverColors.js').ServerColor;
    },
  ];
  open: [path: string];
  home: [];
  refresh: [];
  mkdirRequest: [];
  mkfileRequest: [];
  openUpload: [];
  upload: [files: FileList | File[]];
  uploadFolder: [files: FileList | File[]];
  download: [item: DavResource];
  delete: [item: DavResource];
  renameRequest: [item: DavResource];
  requestMove: [item: DavResource];
  stageCopy: [item: DavResource];
  stageCut: [item: DavResource];
  paste: [];
  openSearch: [];
  openTree: [];
  needServer: [];
  closeTree: [];
  refreshTree: [];
  treeOpen: [path: string];
  treeToggle: [node: TreeNode];
  openPin: [pin: import('../composables/usePins.js').PinEntry];
  unpin: [pin: import('../composables/usePins.js').PinEntry];
  pinQr: [item: DavResource];
  pinProperties: [pin: import('../composables/usePins.js').PinEntry];
  pickTagFilter: [color: import('../composables/useItemTags.js').TagColor];
  itemClick: [e: MouseEvent, item: DavResource];
  itemActivate: [item: DavResource];
  properties: [item: DavResource];
  folderProperties: [];
  downloadAll: [];
  edit: [item: DavResource];
  previewOpen: [item: DavResource];
  selectItem: [item: DavResource];
  browseArchive: [item: DavResource];
  closeArchive: [];
  setSort: [order: SortOrder];
  selDownload: [];
  selMove: [];
  selCopy: [];
  selCut: [];
  selDelete: [];
  selSelectAll: [];
  selClear: [];
  'update:searchQuery': [value: string];
  searchToggleScope: [];
  searchStop: [];
  searchCancel: [];
  marqueeDown: [e: PointerEvent];
  addServer: [];
  activateServer: [id: string];
  editServer: [id: string];
  removeServer: [id: string];
  reorderServers: [ids: string[]];
  reorderPins: [keys: string[]];
  openSettings: [];
  closeOverlay: [];
  pickSettingsCategory: [id: SettingsCategory];
  toggleTheme: [];
  pickLang: [lang: Locale];
  applyPreset: [id: string];
  setColor: [key: ColorKey, value: string];
  setOpacity: [key: OpacityKey, value: number];
  resetColors: [];
  resetAllSettings: [];
  setFileOpenAction: [action: FileOpenAction];
  setDoubleClickToOpen: [on: boolean];
  setRenameOnNameClick: [on: boolean];
  setMediumSizePreviews: [on: boolean];
  setShowListingBack: [on: boolean];
  setServerHealthCheck: [on: boolean];
  exportSettings: [includePasswords: boolean];
  importSettings: [file: File];
  treeDelete: [item: DavResource];
  treeRename: [item: DavResource];
  treeMove: [item: DavResource];
  treeCopy: [item: DavResource];
  treeCut: [item: DavResource];
  treeSelect: [item: DavResource];
  treeProperties: [item: DavResource];
  treeQr: [item: DavResource];
  connectPanelSubmit: [
    payload: {
      url: string;
      username: string;
      password: string;
      label: string;
      color?: import('../composables/serverColors.js').ServerColor;
    },
  ];
  connectPanelCancel: [];
  dragStart: [e: PointerEvent, item: DavResource];
}
