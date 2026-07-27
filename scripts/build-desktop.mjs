#!/usr/bin/env node
/**
 * Desktop release build with OS / arch selection.
 *
 * Usage (from repo root):
 *   npm run build:desktop
 *   npm run build:desktop -- --os macos
 *   npm run build:desktop -- --os macos --arch x64
 *   npm run build:desktop -- --os macos --arch universal
 *   npm run build:desktop -- --os windows
 *   npm run build:desktop -- --os linux
 *   npm run build:desktop -- --os macos --bundles app,dmg
 *   npm run build:desktop -- --no-bundle
 *
 * Important: Tauri packages for the *host* OS (or a same-OS arch triple).
 * Cross-OS installers (Windows/Linux from macOS, etc.) are not produced
 * locally — use CI (`.github/workflows/desktop.yml`) or a matching machine.
 */

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const desktopDir = path.join(root, 'apps', 'desktop')

const HOST = process.platform // darwin | win32 | linux

/** @type {Record<string, { host: NodeJS.Platform, arches: Record<string, string>, defaultArch: string, bundles: string[], outHint: string }>} */
const OS = {
  macos: {
    host: 'darwin',
    defaultArch: process.arch === 'arm64' ? 'arm64' : 'x64',
    arches: {
      arm64: 'aarch64-apple-darwin',
      aarch64: 'aarch64-apple-darwin',
      x64: 'x86_64-apple-darwin',
      x86_64: 'x86_64-apple-darwin',
      intel: 'x86_64-apple-darwin',
      universal: 'universal-apple-darwin',
    },
    bundles: ['app', 'dmg'],
    outHint: 'bundle/macos/*.app , bundle/dmg/*.dmg',
  },
  windows: {
    host: 'win32',
    defaultArch: 'x64',
    arches: {
      x64: 'x86_64-pc-windows-msvc',
      x86_64: 'x86_64-pc-windows-msvc',
      arm64: 'aarch64-pc-windows-msvc',
      aarch64: 'aarch64-pc-windows-msvc',
    },
    bundles: ['nsis', 'msi'],
    outHint: 'bundle/nsis/*.exe , bundle/msi/*.msi',
  },
  linux: {
    host: 'linux',
    defaultArch: 'x64',
    arches: {
      x64: 'x86_64-unknown-linux-gnu',
      x86_64: 'x86_64-unknown-linux-gnu',
      arm64: 'aarch64-unknown-linux-gnu',
      aarch64: 'aarch64-unknown-linux-gnu',
    },
    bundles: ['appimage', 'deb'],
    outHint: 'bundle/appimage/*.AppImage , bundle/deb/*.deb',
  },
}

const ALIAS = {
  mac: 'macos',
  darwin: 'macos',
  osx: 'macos',
  win: 'windows',
  win32: 'windows',
  windows: 'windows',
  linux: 'linux',
}

function printHelp() {
  console.log(`Desktop build

Usage:
  npm run build:desktop [-- --os <macos|windows|linux>] [-- --arch <…>] [tauri flags…]

Options:
  --os <name>         Target OS (default: current host)
  --arch <name>       Target arch (macos: arm64|x64|universal; windows/linux: x64|arm64)
  --bundles <list>    Pass-through to tauri (e.g. app,dmg)
  --no-bundle         Build binary only, skip installers
  --help              Show this help

Examples:
  npm run build:desktop
  npm run build:desktop -- --os macos --arch arm64
  npm run build:desktop -- --os macos --arch universal
  npm run build:desktop -- --os macos --bundles dmg
  npm run build:desktop -- --os windows          # requires Windows host / CI

Artifacts land under:
  apps/desktop/src-tauri/target/<triple>/release/bundle/
  (native host build without --target uses target/release/bundle/)

Why only dmg/macos on this Mac?
  Tauri emits installers for the OS you build ON. Windows (nsis/msi) and
  Linux (appimage/deb) appear when building on those OSes or via GitHub Actions.
`)
}

function parseArgs(argv) {
  /** @type {{ os: string | null, arch: string | null, help: boolean, passthrough: string[] }} */
  const out = { os: null, arch: null, help: false, passthrough: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--help' || a === '-h') out.help = true
    else if (a === '--os' || a === '--platform') out.os = argv[++i] ?? null
    else if (a.startsWith('--os=')) out.os = a.slice(5)
    else if (a === '--arch') out.arch = argv[++i] ?? null
    else if (a.startsWith('--arch=')) out.arch = a.slice(7)
    else out.passthrough.push(a)
  }
  return out
}

function hostOsKey() {
  if (HOST === 'darwin') return 'macos'
  if (HOST === 'win32') return 'windows'
  if (HOST === 'linux') return 'linux'
  throw new Error(`Unsupported host platform: ${HOST}`)
}

function resolveOsKey(raw) {
  if (!raw) return hostOsKey()
  const key = ALIAS[raw.toLowerCase()]
  if (!key || !OS[key]) {
    throw new Error(`Unknown --os "${raw}". Use: macos | windows | linux`)
  }
  return key
}

const args = parseArgs(process.argv.slice(2))
if (args.help) {
  printHelp()
  process.exit(0)
}

let osKey
try {
  osKey = resolveOsKey(args.os)
} catch (e) {
  console.error(String(e?.message ?? e))
  process.exit(1)
}

const spec = OS[osKey]
if (spec.host !== HOST) {
  console.error(`Cannot build --os ${osKey} on this machine (${HOST}).

Tauri produces native installers only on a matching OS:
  macos   → .app / .dmg
  windows → nsis / msi
  linux   → AppImage / deb

On this Mac you will only see bundle/macos and bundle/dmg — that is expected.
For Windows/Linux artifacts use GitHub Actions (.github/workflows/desktop.yml)
or build on a Windows/Linux host:

  npm run build:desktop -- --os windows
  npm run build:desktop -- --os linux
`)
  process.exit(1)
}

const archKey = (args.arch ?? spec.defaultArch).toLowerCase()
const triple = spec.arches[archKey]
if (!triple) {
  console.error(
    `Unknown --arch "${args.arch}" for ${osKey}. Supported: ${Object.keys(spec.arches).join(', ')}`,
  )
  process.exit(1)
}

const tauriArgs = ['tauri', 'build', '--target', triple, ...args.passthrough]

console.log(`Building desktop: os=${osKey} arch=${archKey} target=${triple}`)
console.log(`Expected packages: ${spec.outHint}`)

// Packages export ./dist (gitignored); required after clean / on fresh CI checkout
console.log('$ npm run build:desktop-deps\n')
const deps = spawnSync('npm', ['run', 'build:desktop-deps'], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: process.env,
})
if ((deps.status ?? 1) !== 0) {
  process.exit(deps.status ?? 1)
}

console.log(`$ npx ${tauriArgs.join(' ')}\n`)

const result = spawnSync('npx', tauriArgs, {
  cwd: desktopDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: process.env,
})

if (result.error) {
  console.error(result.error)
  process.exit(1)
}

const code = result.status ?? 1
if (code === 0) {
  console.log(`\nDone. Artifacts:`)
  console.log(`  apps/desktop/src-tauri/target/${triple}/release/bundle/`)
  console.log(`  (${spec.outHint})`)
}
process.exit(code)
