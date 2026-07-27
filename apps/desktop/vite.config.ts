import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [vue()],
  clearScreen: false,
  base: './',
  resolve: {
    alias: {
      '@webdav-client/core': path.join(root, 'packages/core/src/index.ts'),
      '@webdav-client/platform-api': path.join(root, 'packages/platform-api/src/index.ts'),
      '@webdav-client/platform-tauri': path.join(root, 'packages/platform-tauri/src/index.ts'),
      '@webdav-client/ui': path.join(root, 'packages/ui/src/index.ts'),
    },
  },
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? { protocol: 'ws', host, port: 1421 }
      : undefined,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
  envPrefix: ['VITE_', 'TAURI_'],
  build: {
    target: process.env.TAURI_ENV_PLATFORM === 'windows' ? 'chrome105' : 'safari13',
    minify: !process.env.TAURI_ENV_DEBUG ? 'esbuild' : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
});
