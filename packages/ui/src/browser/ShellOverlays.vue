<script setup lang="ts">
import { t } from '../i18n/index.js';
import ActionDialog from './ActionDialog.vue';
import ConfirmDialog from './ConfirmDialog.vue';
import DragOverlay from './DragOverlay.vue';
import MoveSheet from './MoveSheet.vue';
import PreviewSheet from './PreviewSheet.vue';
import PromptDialog from './PromptDialog.vue';
import PropertiesSheet from './PropertiesSheet.vue';
import EditorConflictSheet from './EditorConflictSheet.vue';
import TextEditorSheet from './TextEditorSheet.vue';
import ToastHost from './ToastHost.vue';
import TransferSheet from './TransferSheet.vue';
import type { ShellOverlayProps } from './shellTypes.js';

/** Runtime props — imported interface macros are unreliable across Vite builds. */
defineProps([
  'path',
  'items',
  'davClient',
  'previewClient',
  'previewItems',
  'relocate',
  'transferPlan',
  'folderProps',
  'textEditor',
  'preview',
  'previewBlobLoader',
  'prompt',
  'confirm',
  'action',
  'toastMessage',
  'toastKind',
  'toastVisible',
  'toastId',
  'theme',
  'marqueeRect',
  'dragActive',
  'dragEntries',
  'dragPointer',
  'dropTarget',
  'dropInvalid',
  'uploads',
  'downloads',
]) as unknown as ShellOverlayProps;
/** Runtime emits — imported type macros are not always registered by Vue. */
const emit = defineEmits([
  'relocateCancel',
  'relocateApply',
  'transferPlanCancel',
  'transferPlanApply',
  'propertiesClose',
  'propertiesNavigate',
  'editorClose',
  'editorSave',
  'editorReload',
  'editorCompare',
  'editorConflictCancel',
  'editorConflictOverwrite',
  'editorConflictServer',
  'update:editorText',
  'previewClose',
  'previewDownload',
  'previewOpenLocal',
  'previewNavigate',
  'previewEdit',
  'previewDelete',
  'previewRename',
  'previewMove',
  'previewCopy',
  'previewCut',
  'previewProperties',
  'previewQr',
  'previewBrowseArchive',
  'promptCancel',
  'promptSubmit',
  'confirmCancel',
  'confirmOk',
  'actionCancel',
  'actionPick',
  'toastClose',
]);
</script>

<template>
  <MoveSheet
    :open="relocate.open"
    :client="davClient"
    :item-name="
      relocate.items.length === 1
        ? relocate.items[0]!.name
        : t('%d items', relocate.items.length)
    "
    :mode="relocate.mode"
    :start-path="path"
    :entries="relocate.items"
    @cancel="emit('relocateCancel')"
    @apply="emit('relocateApply', $event)"
  />
  <TransferSheet
    :open="transferPlan.open"
    :entries="transferPlan.entries"
    :dest-folder="transferPlan.destFolder"
    :mode="transferPlan.mode"
    :can-move="transferPlan.canMove"
    :can-copy="transferPlan.canCopy"
    @cancel="emit('transferPlanCancel')"
    @apply="emit('transferPlanApply', $event)"
  />
  <PropertiesSheet
    :open="folderProps.open"
    :item="folderProps.item"
    :selection="folderProps.selection"
    :meta="folderProps.meta"
    :stats="folderProps.stats"
    :extras="folderProps.extras"
    :busy="folderProps.busy"
    :items="items"
    @close="emit('propertiesClose')"
    @navigate="emit('propertiesNavigate', $event)"
  />
  <TextEditorSheet
    :open="textEditor.open"
    :item="textEditor.item"
    :text="textEditor.text"
    :dirty="textEditor.dirty"
    :loading="textEditor.loading"
    :saving="textEditor.saving"
    :error="textEditor.error"
    :byte-size="textEditor.byteSize"
    :perf-mode="textEditor.perfMode"
    :from-draft="textEditor.fromDraft"
    :theme="theme"
    @close="emit('editorClose')"
    @save="emit('editorSave')"
    @reload="emit('editorReload')"
    @compare="emit('editorCompare')"
    @update:text="emit('update:editorText', $event)"
  />
  <EditorConflictSheet
    :open="!!textEditor.conflict"
    :conflict="textEditor.conflict ?? null"
    :theme="theme"
    @cancel="emit('editorConflictCancel')"
    @overwrite="emit('editorConflictOverwrite')"
    @server="emit('editorConflictServer')"
  />
  <PreviewSheet
    :open="preview.open"
    :item="preview.item"
    :client="previewClient !== undefined ? previewClient : davClient"
    :items="previewItems ?? items"
    :blob-loader="previewBlobLoader"
    :theme="theme"
    @close="emit('previewClose')"
    @download="emit('previewDownload', $event)"
    @open="emit('previewOpenLocal', $event)"
    @navigate="emit('previewNavigate', $event)"
    @edit="emit('previewEdit', $event)"
    @delete="emit('previewDelete', $event)"
    @rename="emit('previewRename', $event)"
    @move="emit('previewMove', $event)"
    @copy="emit('previewCopy', $event)"
    @cut="emit('previewCut', $event)"
    @properties="emit('previewProperties', $event)"
    @qr="emit('previewQr', $event)"
    @browse-archive="emit('previewBrowseArchive', $event)"
  />
  <PromptDialog
    :open="prompt.open"
    :request="prompt.request"
    @cancel="emit('promptCancel')"
    @submit="emit('promptSubmit', $event)"
  />
  <ConfirmDialog
    :open="confirm.open"
    :request="confirm.request"
    @cancel="emit('confirmCancel')"
    @confirm="emit('confirmOk')"
  />
  <ActionDialog
    :open="action.open"
    :request="action.request"
    @cancel="emit('actionCancel')"
    @pick="emit('actionPick', $event)"
  />
  <ToastHost
    :message="toastMessage"
    :kind="toastKind"
    :visible="!!toastVisible"
    :toast-id="toastId ?? 0"
    @close="emit('toastClose')"
  />
  <div
    v-if="marqueeRect"
    class="wd-selection-rect"
    :style="{
      left: `${marqueeRect.left}px`,
      top: `${marqueeRect.top}px`,
      width: `${marqueeRect.width}px`,
      height: `${marqueeRect.height}px`,
    }"
  />
  <DragOverlay
    :drag-active="dragActive"
    :drag-entries="dragEntries"
    :drag-pointer="dragPointer"
    :drop-target="dropTarget"
    :drop-invalid="dropInvalid"
  />
</template>
