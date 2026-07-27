import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DAV_PROXY_PREFIX } from '@webdav-client/platform-api';
import { handleDavProxy } from '@webdav-client/proxy';
import { serveStaticFile } from './static.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface ServeOptions {
  port?: number;
  staticDir: string;
  davBaseUrl?: string;
  /** Prefill + auto-connect when davBaseUrl is set (default: true if url given). */
  autoConnect?: boolean;
}

export async function startServer(options: ServeOptions): Promise<http.Server> {
  const port = options.port ?? 8787;
  const staticDir = path.resolve(options.staticDir);

  try {
    await fs.access(path.join(staticDir, 'index.html'));
  } catch {
    throw new Error(
      `Web UI not found in ${staticDir}\n` +
        `Build it first: npm run build -w @webdav-client/web`,
    );
  }

  const hasUrl = Boolean(options.davBaseUrl?.trim());
  const configJson = JSON.stringify(
    {
      useDavProxy: true,
      davBaseUrl: options.davBaseUrl || '',
      autoConnect: options.autoConnect ?? hasUrl,
      appName: 'WebDAV Client',
      uiBase: '/',
    },
    null,
    2,
  );

  const server = http.createServer(async (req, res) => {
    try {
      const url = req.url || '/';
      if (url === '/config.json') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(configJson);
        return;
      }
      if (url.startsWith(DAV_PROXY_PREFIX)) {
        await handleDavProxy(req, res);
        return;
      }
      await serveStaticFile(staticDir, url, res);
    } catch (e) {
      console.error(e);
      if (!res.headersSent) res.writeHead(500);
      res.end('Internal error');
    }
  });

  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const ui = `http://127.0.0.1:${port}/`;
  console.log(`WebDAV Client UI: ${ui}`);
  console.log(`DAV proxy:        ${ui.replace(/\/$/, '')}${DAV_PROXY_PREFIX}/…`);
  if (hasUrl) console.log(`Preset server:    ${options.davBaseUrl}`);
  return server;
}

export function defaultStaticDir(): string {
  // src/ or dist/ → apps/web/dist
  return path.resolve(__dirname, '../../web/dist');
}
