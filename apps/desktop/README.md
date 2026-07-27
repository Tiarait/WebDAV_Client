# WebDAV Client — Desktop

The desktop app is built with [Tauri 2](https://v2.tauri.app/) and uses the same Vue UI as the web version.

Desktop-specific functionality includes native HTTP requests, OS keychain storage, filesystem drag & drop, and native file dialogs.

## Requirements

End users only need the installed application. Node.js, npm, Rust, or a separate browser are not required.

| OS            | Package           | Runtime       |
| ------------- | ----------------- | ------------- |
| macOS 11+     | `.dmg` / `.app`   | System WebKit |
| Windows 10/11 | NSIS `.exe`       | WebView2      |
| Linux         | AppImage / `.deb` | WebKit        |

The desktop client connects directly to WebDAV servers using native HTTP. No local proxy process is required.

## Platform features

* Native HTTP requests without browser CORS restrictions
* Credentials stored in the OS keychain
* Finder / Explorer file drag & drop
* Drag files from the app to the desktop
* Native Open / Save dialogs
* PDF file handling
* Chunked uploads for large files
* Native application menu

## Development

### Prerequisites

Install:

1. [Rust](https://rustup.rs/)
2. [Tauri platform dependencies](https://v2.tauri.app/start/prerequisites/)

Platform dependencies include Xcode Command Line Tools on macOS and the WebView2 SDK on Windows.

### Development server

From the repository root:

```bash
npm install
npm run tauri:dev -w @webdav-client/desktop
```

Or from the desktop app directory:

```bash
cd apps/desktop
npx tauri dev
```

The Vite development server runs at:

```text
http://localhost:1420
```

The desktop development build uses native HTTP directly; the web `/api/dav` proxy is not used.

### Production build

From the repository root:

```bash
npm run build:desktop
npm run build:desktop -- --os macos --arch arm64
npm run build:desktop -- --help
```

Only the **current OS** is packaged (macOS → `.app` / `.dmg`). Windows/Linux installers need a matching host or CI — see [`docs/desktop-release.md`](../../docs/desktop-release.md).

Artifacts (with `--target`):

```text
src-tauri/target/<rust-triple>/release/bundle/
```

Typical folders **per host OS**:

```text
macos + dmg     # when building on macOS
nsis + msi      # when building on Windows
appimage + deb  # when building on Linux
```

## Windows

The NSIS installer is the recommended package for public releases.

It provides per-user installation, Start Menu integration, uninstall support, and WebView2 bootstrap when required.

A standalone `.exe` can be used for testing when WebView2 is already installed, but it is not a fully self-contained portable build.

MSI is optional; NSIS is the primary Windows package.

## Versioning

Keep the desktop version synchronized in:

```text
apps/desktop/package.json
apps/desktop/src-tauri/Cargo.toml
apps/desktop/src-tauri/tauri.conf.json
```

## Signing

For public distribution:

* **macOS:** use Apple Developer ID signing and notarization to avoid Gatekeeper warnings and blocks.
* **Windows:** Authenticode signing is recommended to reduce SmartScreen warnings.

Unsigned builds are suitable for local testing.

## Checks

Run frontend type checking without building Rust:

```bash
npm run typecheck -w @webdav-client/desktop
```
