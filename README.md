[![Stand With Ukraine](https://raw.githubusercontent.com/vshymanskyy/StandWithUkraine/main/banner2-direct.svg)](https://vshymanskyy.github.io/StandWithUkraine/)
[![Issues][issues-shield]][issues-url] [![Version][version-shield]][version-url] [![LinkedIn][linkedin-shield]][linkedin-url] [![DeepWiki][deepwiki-shield]][deepwiki-url]

# [WebDAV Client](https://tiarait.github.io/WebDAV_Client-Intro/)

A cross-platform WebDAV client for the web and desktop.

Use it in a browser or install the native desktop app on macOS or Windows. The same Vue 3 interface runs across platforms, while the desktop app adds direct WebDAV connections, OS keychain storage, and Finder / Explorer drag & drop.

> **First release:** Web and desktop versions are ready to use. More features are planned.

## Features

* Browse and manage files on WebDAV servers
* Web app and native desktop apps from the same codebase
* macOS and Windows support
* Direct WebDAV connections from the desktop app
* Credentials stored in the OS keychain on desktop
* Finder / Explorer drag & drop
* CLI proxy for environments where browser access to WebDAV is restricted
* Shared Vue 3 UI across platforms
* TypeScript monorepo with platform-specific adapters
* Optional embed into a host app (static assets + runtime config)

## Screenshots

![WebDAV Client](./screenshots/main.png)

| | |
| --- | --- |
| ![0 · Connect](./screenshots/0.png) | ![1 · Browse](./screenshots/1.png) |
| ![2 · Context menu & tags](./screenshots/2.png) | ![3 · Preview](./screenshots/3.png) |
| ![4 · Markdown editor](./screenshots/4.png) | ![5 · Grid with previews](./screenshots/5.png) |
| ![6 · Transfers](./screenshots/6.png) | ![7 · Appearance](./screenshots/7.png) |
| ![8 · Dual pane](./screenshots/8.png) | ![9 · Dual pane previews](./screenshots/9.png) |
| ![10 · Light theme](./screenshots/10.png) | |

## Download

Desktop builds are available on the [GitHub Releases](../../releases) page.

| Platform | Download                          |
| -------- | --------------------------------- |
| macOS    | `.dmg`                            |
| Windows  | `.exe` installer                  |
| Web      | Run locally or deploy the web app |

The desktop application does not require Node.js, npm, Rust, or a separate browser.

### Windows

The recommended package is the NSIS installer. It installs the application and handles WebView2 if it is not already available.

### macOS

The application is distributed as a `.dmg`.

Public macOS builds need to be signed and notarized by Apple. Unsigned builds may show a Gatekeeper warning.

## Quick start

### Web

Requirements: Node.js and npm.

```bash
npm install

npm run build -w @webdav-client/core
npm run build -w @webdav-client/platform-api
npm run build -w @webdav-client/proxy

npm run dev
```

Open:

```text
http://127.0.0.1:5173
```

The development server includes the `/api/dav` proxy.

### Embed into a host app (optional)

Build a host-oriented SPA (for example WebDAV FS APK):

```bash
npm run build:embed-assets
# → apps/web/dist-embed/

npm run copy:embed-assets -- /path/to/…/assets/client
```

Defaults come from `apps/web/embed.webdavfs.json` (`uiBase: /~assets~/`). The host can override them at runtime via `/config-js`.

For a generic static deploy, edit `apps/web/embed.config.json` and run:

```bash
npm run build:embed -w @webdav-client/web
# → apps/web/dist/
```

### CLI proxy

Build the web app:

```bash
npm run build -w @webdav-client/web
```

Start the proxy:

```bash
npx tsx apps/cli/src/cli.ts serve --url http://your-webdav-server:8080/
```

## Desktop development

The desktop app is built with [Tauri 2](https://v2.tauri.app/).

Install [Rust](https://rustup.rs/) and the required [Tauri platform dependencies](https://v2.tauri.app/start/prerequisites/).

Run the desktop app with hot reload:

```bash
npm install
npm run tauri:dev -w @webdav-client/desktop
```

Build a production desktop package:

```bash
npm run build:desktop
```

Build artifacts are generated in:

```text
apps/desktop/src-tauri/target/release/bundle/
```

For desktop-specific notes, see [`apps/desktop/README.md`](./apps/desktop/README.md).

## Project structure

```text
.
├── apps/
│   ├── web/           # Vite web app
│   ├── cli/           # CLI proxy
│   └── desktop/       # Tauri desktop app
│
└── packages/
    ├── core/          # WebDAV protocol and core logic
    ├── platform-api/  # Platform abstraction
    ├── platform-web/  # Browser implementation
    ├── platform-tauri/# Tauri implementation
    ├── proxy/         # Node.js WebDAV proxy
    └── ui/            # Shared Vue 3 UI
```

## Development

Build all packages:

```bash
npm run build
```

Run the desktop app:

```bash
npm run tauri:dev -w @webdav-client/desktop
```

## Roadmap

The next major feature planned is file synchronization for the desktop app.

## License

[Apache-2.0](./LICENSE)


[linkedin-url]: https://linkedin.com/in/tiarait
[linkedin-shield]: https://img.shields.io/badge/-LinkedIn-black.svg?style=for-the-badge&logo=linkedin&colorB=555
[issues-shield]: https://img.shields.io/github/issues/Tiarait/WebDAV_Client.svg?style=for-the-badge
[issues-url]: https://github.com/Tiarait/WebDAV_Client/issues
[version-url]: https://github.com/Tiarait/WebDAV_Client/releases
[version-shield]: https://img.shields.io/badge/Version-0.3.0-blue?style=for-the-badge


[deepwiki-url]: https://deepwiki.com/Tiarait/WebDAV_Client
[deepwiki-shield]: https://img.shields.io/badge/ASK-DeepWiki-blue?style=for-the-badge


