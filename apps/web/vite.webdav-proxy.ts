import type { Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { DAV_PROXY_PREFIX } from '@webdav-client/platform-api';
import {
  formatUpstreamFetchError,
  handleDavProxy,
} from '@webdav-client/proxy';

/** Dev middleware — same handler as apps/cli. */
export function webdavProxyPlugin(): Plugin {
  return {
    name: 'webdav-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith(DAV_PROXY_PREFIX)) return next();
        try {
          await handleDavProxy(req as IncomingMessage, res as ServerResponse);
        } catch (e) {
          if (!res.headersSent) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.end(formatUpstreamFetchError(e));
          }
        }
      });
    },
  };
}
