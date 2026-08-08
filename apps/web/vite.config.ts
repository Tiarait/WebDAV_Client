import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { webdavProxyPlugin } from './vite.webdav-proxy';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');

type EmbedFile = {
  uiBase?: string;
  [key: string]: unknown;
};

function readEmbedConfig(): EmbedFile {
  const name = process.env.WD_EMBED_CONFIG || 'embed.config.json';
  const p = path.isAbsolute(name) ? name : path.join(__dirname, name);
  if (!fs.existsSync(p)) return {};
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8')) as EmbedFile;
  } catch {
    return {};
  }
}

/** `npm run build:embed` sets WD_EMBED=1 — then Vite base + dist/config.json come from embed.config.json. */
const embedBuild = process.env.WD_EMBED === '1';
const embed = embedBuild ? readEmbedConfig() : {};
const base = process.env.VITE_BASE || (embedBuild ? embed.uiBase : undefined) || '/';

/** Writes runtime config.json into dist from embed.config.json. */
function emitEmbedConfigPlugin(runtime: EmbedFile): Plugin {
  return {
    name: 'emit-embed-config',
    apply: 'build',
    writeBundle(options) {
      const outDir = options.dir || path.join(__dirname, 'dist');
      const payload = {
        ...runtime,
        uiBase: base,
      };
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(
        path.join(outDir, 'config.json'),
        `${JSON.stringify(payload, null, 2)}\n`,
        'utf8',
      );
    },
  };
}

export default defineConfig({
  plugins: [
    vue(),
    webdavProxyPlugin(),
    ...(embedBuild ? [emitEmbedConfigPlugin(embed)] : []),
  ],
  base,
  resolve: {
    alias: {
      '@webdav-client/core': path.join(root, 'packages/core/src/index.ts'),
      '@webdav-client/platform-api': path.join(root, 'packages/platform-api/src/index.ts'),
      '@webdav-client/platform-web': path.join(root, 'packages/platform-web/src/index.ts'),
      '@webdav-client/proxy': path.join(root, 'packages/proxy/src/index.ts'),
      '@webdav-client/ui': path.join(root, 'packages/ui/src/index.ts'),
    },
  },
  server: {
    port: 5173,
  },
  publicDir: 'public',
});
