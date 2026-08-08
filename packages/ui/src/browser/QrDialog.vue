<script setup lang="ts">
import { nextTick, onUnmounted, ref, watch } from 'vue';
import { encode } from 'uqr';
import { t, useI18n } from '../i18n/index.js';
import { createBackdropPressGuard } from './dismissOutside.js';

const { locale } = useI18n();

const props = defineProps<{
  open: boolean;
  url: string;
  filename: string;
}>();

const emit = defineEmits<{
  close: [];
}>();

const canvasRef = ref<HTMLCanvasElement | null>(null);
const copyLabel = ref(t('Copy'));

watch(
  () => [props.open, props.url] as const,
  async ([isOpen]) => {
    copyLabel.value = t('Copy');
    if (!isOpen) return;
    await nextTick();
    drawQr(props.url);
  },
);

onUnmounted(() => {
  /* noop */
});

function drawQr(text: string) {
  const canvas = canvasRef.value;
  if (!canvas || !text) return;
  const size = 256;
  const qr = encode(text, { border: 2 });
  const modules = qr.size;
  const cell = Math.max(1, Math.floor(size / modules));
  const dim = cell * modules;
  canvas.width = dim;
  canvas.height = dim;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, dim, dim);
  ctx.fillStyle = '#000';
  for (let y = 0; y < modules; y++) {
    const row = qr.data[y]!;
    for (let x = 0; x < modules; x++) {
      if (row[x]) ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }
}

async function onCopy() {
  try {
    await navigator.clipboard.writeText(props.url);
  } catch {
    const input = document.querySelector('.qr-url-input') as HTMLInputElement | null;
    input?.select();
    document.execCommand('copy');
  }
  copyLabel.value = t('Copied');
  window.setTimeout(() => {
    copyLabel.value = t('Copy');
  }, 2000);
}

const overlayGuard = createBackdropPressGuard();

function onOverlayClick(e: MouseEvent) {
  if (overlayGuard.shouldDismiss(e)) emit('close');
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault();
    emit('close');
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="qr-dialog-overlay"
      :data-i18n="locale"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      @pointerdown="overlayGuard.onPointerDown"
      @click="onOverlayClick"
      @keydown="onKey"
    >
      <div class="qr-dialog" @click.stop>
        <div class="qr-header">
          <h3>{{ t('QR Code') }}</h3>
          <p class="qr-filename">{{ filename }}</p>
        </div>
        <div class="qr-code-container">
          <canvas ref="canvasRef" />
        </div>
        <div class="qr-url-container">
          <input class="qr-url-input" type="text" :value="url" readonly />
          <button type="button" class="qr-copy-btn" @click="onCopy">{{ copyLabel }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
