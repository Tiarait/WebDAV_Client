#!/usr/bin/env node
import { defaultStaticDir, startServer } from './serve.js';

const args = process.argv.slice(2);
const cmd = args[0] || 'serve';

function flag(name: string): string | undefined {
  const i = args.indexOf(name);
  if (i >= 0 && args[i + 1]) return args[i + 1];
  const pref = args.find((a) => a.startsWith(`${name}=`));
  return pref ? pref.slice(name.length + 1) : undefined;
}

function hasFlag(name: string): boolean {
  return args.includes(name);
}

async function main() {
  if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.log(`Usage:
  webdav-client serve [options]

Options:
  --port <n>       Listen port (default 8787)
  --url <url>      Preset WebDAV URL (also enables auto-connect)
  --dir <path>     Path to apps/web/dist
  --no-auto        Do not auto-connect even if --url is set

Example:
  npm run build -w @webdav-client/web
  npx tsx apps/cli/src/cli.ts serve --url http://192.168.31.114:8080/
`);
    return;
  }

  if (cmd !== 'serve' && !cmd.startsWith('-')) {
    console.error(`Unknown command: ${cmd}`);
    process.exit(1);
  }

  const port = Number(flag('--port') || process.env.PORT || 8787);
  const davBaseUrl = flag('--url') || process.env.WEBDAV_URL;
  const staticDir = flag('--dir') || defaultStaticDir();
  const autoConnect = hasFlag('--no-auto') ? false : undefined;

  await startServer({ port, staticDir, davBaseUrl, autoConnect });
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
