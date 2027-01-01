# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

`brs-desktop` is an Electron desktop wrapper around the **`brs-engine`** npm package (the BrightScript
simulation engine) plus **`brs-scenegraph`** (SceneGraph XML extension, alpha). Its job is to turn the
engine into a full Roku *device* simulator: network services (ECP/SSDP, web installer, telnet debugger),
device settings/persistence, menus, and an integrated Monaco-based code editor + console.

Language/runtime issues (BrightScript semantics, `roXXX` components) belong to `brs-engine`, not this repo.

## Commands

```bash
npm install            # postinstall runs electron-builder install-app-deps
npm run start          # dev mode: webpack watch (build/start.js) + spawns electron on first successful build
npm run build          # webpack dev build into app/
npm run release        # webpack production build into app/ (what CI runs)
npm run dist           # production build + electron-builder installers for the current platform -> dist/<version>/
npm run clean          # wipe app/
npm test               # vitest run — unit + service integration tests
npm run test:watch     # vitest watch mode
npm run test:coverage  # v8 coverage into coverage/
npm run lint           # eslint (flat config in eslint.config.mjs)
npm run lint:fix       # eslint --fix
npm run prettier       # prettier --check
npm run prettier:write # prettier --write
```

**Always run `npm run lint` and `npm run prettier` before committing**, and fix what they report —
CI runs both, and a formatting-only diff on a later PR re-attributes untouched code to that PR's new
code in SonarCloud (see below). `npm run lint:fix` and `npm run prettier:write` handle most of it.

Other `dist-*` scripts target Windows / Linux (appimage, deb, arm). Installers must be built on their
native OS.

CLI args can be appended to `npm run start` (e.g. `npm run start -- --devtools --console -m hd`); see
`docs/how-to-use.md` for the full list (`-o/-f/-m/-e/-r/-w/-p/-c/-d`).

## Tests

Tests run on **Vitest** (`test/**/*.spec.js`, config in `vitest.config.mjs`). Two layers:

- `test/unit/**` mirrors the `src/` tree and covers pure logic.
- `test/integration/**` boots the real ECP, web installer, telnet and debug servers in-process on
  **ephemeral ports** against a fake window, and drives them over real sockets.

There is **no E2E/Playwright layer**. Window behaviour, menus and anything visual still have to be
verified by running the app — `npm test` passing does not mean the UI works.

**Electron is never loaded.** `vitest.config.mjs` aliases `electron`, `@electron/remote`,
`@lvcabral/electron-preferences`, `@lvcabral/node-ssdp`, `network`, `electron-prompt` and
`electron-about-window` to stubs in `test/mocks/`. Mocking SSDP is what keeps UDP multicast out of CI.
`test/setup/global.js` polyfills `process.getSystemVersion()`, points `app.getPath("userData")` at a
temp dir, and installs a fresh `globalThis.sharedObject` before each test.

Two traps worth knowing:

- Several modules register `ipcMain` handlers **at module-evaluation time** and can never re-register.
  Do not call `ipcMain.removeAllListeners()` in a shared hook — it silently disables the code under
  test. Drive those handlers with `ipcMain.emit(channel, {}, payload)`.
- Routes that read bundled assets via `path.join(__dirname, …)` resolve to `src/` under vite-node
  rather than the webpack bundle's `app/`, so they fail in tests only. Those cases are marked.

When adding an IPC channel, a `gen*Xml` builder, or a debug command, add the matching test — the
whitelist-parity, XML and command-shell specs are the guardrails for those three contracts.

### Static analysis (SonarCloud)

Every PR is gated on SonarCloud's **new code** Quality Gate: A ratings for security, reliability and
maintainability, and hotspots 100% reviewed. The project key is `lvcabral_brs-emu-app`, which does not
match the repo name. Query findings with `resolved=false`, or already-closed issues come back too and
the list looks far worse than it is:

```bash
gh pr checks <PR>
curl -s "https://sonarcloud.io/api/issues/search?componentKeys=lvcabral_brs-emu-app&pullRequest=<PR>&resolved=false&ps=100"
```

**Moving code re-attributes it to new code**, so an extraction can pull an existing finding onto your
PR without you having written anything new. Check what a finding points at before assuming you caused it.

Rules this codebase trips most often, worth writing to up front:

| Rule | What it wants |
| --- | --- |
| S4790 | No weak hashes (MD5, SHA-1). Where a wire protocol mandates one, route every call through a single helper carrying the justification, so there is one documented exemption instead of many. |
| S5443 | No fixed path under a shared temp directory. Use `fs.mkdtempSync(path.join(os.tmpdir(), …))` — unique and owner-only. |
| S1313 | No hardcoded IP addresses. In fixtures and docs use the RFC 5737 ranges (`192.0.2.0/24`); loopback and subnet masks are fine. |
| S2699 | Every test needs at least one explicit `expect()`. A helper that throws on timeout does not count — assert the outcome after awaiting it. Empty `it.skip` bodies are flagged too; a comment explaining the gap says more. |
| S4123 | `@returns` on an `async` function must be `Promise<T>`. Type inference reads JSDoc and trusts it over the `async` keyword, so a wrong annotation makes correct `await` code look like a bug. |
| S3776 | Keep cognitive complexity under 25. A lookup table beats a long `switch` or `else if` chain. |
| S8786 | No super-linear regex on externally supplied input. Measure before rewriting: emulated atomic groups remove backtracking inside a pattern but not the cost of a global scan retrying every start position. |
| S5843 | Regex complexity at most 20. Split a long keyword alternation into several rules; the local lint scores a few points below SonarCloud. |
| S1128 | Remove the imports a refactor leaves behind. |
| S6594, S6353 | `RegExp.test()` or `.exec()` over `String.match()`; `\d` over `[0-9]`. |
| S7755, S7771 | `.at(-1)` and negative `splice` indices over `length - n`. |
| S7781, S7780, S7757 | `replaceAll` over `replace(/…/g)`; `String.raw` over escaped backslashes; class fields over constructor assignment of constants. |

`npm run lint` enforces the rules above that have a type-free ESLint equivalent (`sonarRules` in
`eslint.config.mjs`, via `eslint-plugin-sonarjs`, `unicorn` and `import`), so they fail locally before
a push. Not covered: S2699, S2871, S1128, S6353 (the plugin needs TypeScript type info for them),
S4123, and S9383 (floating promises). The security hotspot rules are off under `test/`, matching
SonarCloud, which does not run them on test code.

When a finding is deliberately left open, record why in a comment at the code rather than only in the
PR description — the next person to meet it will be reading the file, not the pull request.

### `npm audit`

Both `npm audit` and `npm audit --omit=dev` report **0** — nothing vulnerable ships, dev or prod.
The `overrides` block in `package.json` is what keeps it that way; verify empirically (clean
`package-lock-only` install with an override stripped, then `npm audit`) before touching it rather
than assuming from the package name alone:

- `dompurify: ^3.5.0` is load-bearing — `monaco-editor` (0.56.0 through 0.58.0) pins an older `dompurify`,
  and everything below 3.5.0 trips GHSA-hrxw-jjj6-2g2j (high). Monaco is a devDependency but is bundled
  into `app/editor.js`, so this one ships even though `--omit=dev` can't see it.
- `"minimatch@^10": "^11.0.33"` is load-bearing — minimatch below 11.0.1 trips GHSA-g3hv-75wg-m249, 11.0.0
  through 11.0.24 trip six more, and
  `app-builder-lib`, `eslint-plugin-sonarjs` and `filelist` all still ask for `^10` upstream. It is
  **version-scoped** on purpose, so the `minimatch@3`/`glob@7` subtree stays untouched (see the trap
  below). Major 11 dropped `makeRe`/`regexp` from the public API, but those consumers only use
  `new Minimatch()`, `.set`, `.negate`, `.match()` and the top-level `match()`, which are unchanged.
  It was verified on 2026-11-15 by packaging with `electron-builder --dir` under minimatch 10 and 11
  and diffing `asar list`: both produced the same 7757 entries. Drop it once all three ship `^11`.
- `@electron/universal: ^3.0.6` is load-bearing — without it `app-builder-lib@26` resolves
  `universal@2.0.3`, whose `minimatch` is in the vulnerable range (6 moderate findings).
- `"glob@^14": "^15.0.14"`, `"tar@^7": "^8.2.1"` and `"semver@~7.7.3": "^7.8.6"` are load-bearing and
  version-scoped. They cover what `@electron/asar` (glob) and `app-builder-lib`/`node-gyp` (tar, semver)
  ask for, whose own ranges stop short of the fixed releases. `glob@7` and `semver@5/6` stay untouched.
  Verified on 2027-01-01 by packaging before and after: `asar list` gave the same 7757 entries.
- `html-webpack-plugin` was removed on 2027-01-01: every published `html-minifier-terser` (<=8.0.0) is
  flagged, so no override could clear it. `build/webpack.app.config.js` now renders `index.ejs` and
  `editor.ejs` through `CopyWebpackPlugin`. Only `<%= name %>` placeholders work there, and each template
  carries its own `<script defer>` tag for its bundle. Don't add the plugin back while that holds.
- `@electron/asar: ^4.3.4` and `filelist: ^2.0.2` are not needed for the audit today. Without the asar
  override, `app-builder-lib` falls back to its pinned `3.4.1`, which uses `glob@7`/`minimatch@3`; neither
  is flagged. They mirror what `electron-builder@27-alpha` uses upstream (Node >=22.12) and keep the
  packaging verified above unchanged, so leave them in place. If the asar override stays, keep it at
  `>=4.3.2`: 4.0.0–4.3.1 depend on vulnerable `glob` (<=14.0.1, GHSA-3g3m-2fjr-6pw4).
- Never override `brace-expansion` to 5.x or `minimatch` to 10.x/11.x **globally** — their CJS entries
  export objects, while `minimatch@3/5` and `glob@7` call them as functions. That breaks the build at
  runtime even though it resolves the audit. Use a version-scoped key such as `"minimatch@^10"`. A
  scoped override goes stale as upstream catches up, though. minimatch@10's own `package.json` has
  required `brace-expansion ^5.x` natively since at least 10.2.6, so the old
  `"minimatch@10.2.5": {...}` override was removed on 2026-08-19 (see history for
  `fix(deps): resolve npm audit findings without breaking minimatch@3 chain`, 2026-08-09).
- `npm audit fix --force` wants to *downgrade* dependencies. Don't run it.

Re-verify after bumping `electron-builder`, `eslint-plugin-sonarjs`, `monaco-editor`, `vitest`, or
`@vitest/coverage-v8` —
any of them can shift what a transitive dep naturally resolves to and make an override redundant or
newly necessary.

Releases: bump `package.json` version, update `CHANGELOG.md`, then `git tag -a vX.Y.Z && git push --follow-tags`.
The GitHub Actions workflow builds a draft release. Local notarized builds need the `.env` Apple
credentials and uncommenting `require('dotenv').config()` in `build/notarize.mac.js` (see `docs/release.md`).

## Architecture

### Process split

Everything under `src/` is bundled by webpack into `app/` — three entry points, two webpack configs:

| Entry | Config target | Output |
| --- | --- | --- |
| `src/main.js` | `electron-renderer` base, node externals | `app/main.js` (Electron main process) |
| `src/app/app.js` | same | `app/app.js` + `app/index.html` (simulator window) |
| `src/app/editor.js` | `web`, externals overridden so everything bundles | `app/editor.js` + `app/editor.html` |

`src/app/preload.js` is *copied*, not bundled (CommonJS `require` only, no ESM/import). Engine libs
(`brs.api.js`, `brs.worker.js`, `brs-sg.js`) are copied from `node_modules/brs-engine|brs-scenegraph`
into `app/lib/` by CopyWebpackPlugin — bumping those packages changes what ships without touching `src/`.

### Main process (`src/main.js` + `src/helpers/` + `src/menu/` + `src/server/`)

- Builds the canonical `deviceInfo` object (model, locale, display mode, network info, appList…) and
  parks it on `globalThis.sharedObject` alongside `theme` and `backgroundColor`. Renderer reads it via
  `@electron/remote`'s `getGlobal("sharedObject")` in preload. This is the shared-state backbone —
  changes to device config generally mean: update `sharedObject`, persist via settings, *and* push an
  IPC event to the renderer.
- Registers COOP/COEP/CORP response headers so the engine can use `SharedArrayBuffer` in its worker.
  Since Electron 43, `file://` documents no longer get `crossOriginIsolated` even with those headers
  set ([electron/electron#50789](https://github.com/electron/electron/pull/50789)), so the app windows
  load from a privileged `app://` scheme instead (`src/helpers/protocol.js`; `registerAppScheme()`
  before `ready`, `enableAppProtocol(__dirname, path.join(app.getPath("userData"), ICONS_DIR))`
  after). The handler serves `app/` plus, via the `/userdata/` prefix, only the `icons/`
  subdirectory of `userData` — deliberately not all of `userData`, since `brs-settings.json` there
  stores the installer/peerRoku passwords in plaintext. `toastify-js` is copied into
  `app/lib`/`app/css` rather than referenced via `../node_modules/...` for the same reason (nothing
  outside those two roots is reachable). **The handler must stay synchronous** (`fs.readFileSync`):
  an async handler resolves a synchronous `XMLHttpRequest` (`open(..., false)`, which `brs-engine`'s
  `RoURLTransfer` uses) with `status === 200` but an empty body — `fetch()` is unaffected. That same
  scheme change is why the Home app's per-app icons need a companion fix in the separate
  `brs-home-sg` project's `components/ContentTask.brs`: it only routed `file:`-scheme icon URLs
  through `roUrlTransfer`→`tmp:` caching (`PosterGrid`'s `HDPosterUrl` only loads `pkg:`/`http(s):`
  natively), so it now allowlists the natively-loadable schemes instead of blocklisting `file:`.
  Icon filenames (`helpers/hash.js`'s `iconFileName()`) are `<zip path hash>.png`, saved by
  `helpers/files.js`'s `"saveIcon"` handler; `helpers/files.js`'s `migrateIconCache()` runs once on
  every startup to move any icon a pre-2.5.0 install cached at the `userData` root (rather than
  `icons/`) into the new location, and is a cheap no-op once nothing is left to move. The origin
  change orphans `localStorage` the same way — Chromium keeps every origin's `localStorage` in one
  shared LevelDB database, so the data isn't gone, just unreachable under the new origin.
  `helpers/files.js`'s `migrateLocalStorage()` handles this the expensive way `migrateIconCache()`
  doesn't need to: it opens a hidden `BrowserWindow` at the old `file://index.html` URL (which
  shares one `file://` origin with `editor.html`, confirmed empirically — loading either one
  exposes the same entries), reads `Object.entries(localStorage)` out of it, and replays whatever
  isn't already present into the real window's `localStorage`, gated by a `LOCAL_STORAGE_MIGRATED_MARKER`
  file in `userData` so it doesn't pay for a hidden window on every future launch.
- `src/helpers/cors.js`'s `enableCorsHeaders()` (registered on `session.defaultSession` from
  `main.js`) injects permissive CORS headers on every response — `file://` got that behavior for
  free (Electron's universal file-URL access), `app://` doesn't, and real channels routinely fetch
  cross-origin CDN content with no CORS headers of their own. Any `Access-Control-Allow-*` header
  the origin server already sent must be cleared first — a duplicate `Access-Control-Allow-Origin`
  is itself a CORS violation. A request whose credentials mode is `"include"` (`RoURLTransfer` sets
  `xhr.withCredentials` when a channel calls `roUrlTransfer.EnableCookies()`) makes the Fetch spec
  reject the naive wildcard values: `Access-Control-Allow-Origin: "*"` is forbidden outright for a
  credentialed response, and `Access-Control-Allow-Headers: "*"` stops meaning "anything" and is
  read as the literal header name `"*"`. Both are handled the same way — reflect the real request's
  `Origin` and `Access-Control-Request-Headers` back verbatim instead of hardcoding a wildcard,
  which is valid for credentialed and non-credentialed requests alike and exactly as permissive.
  `onHeadersReceived`'s details carry no request headers, so an `onBeforeSendHeaders` listener
  captures `Origin`/`Access-Control-Request-Headers` per request id for `onHeadersReceived` to read
  back, and `onCompleted`/`onErrorOccurred` (each fires exactly once per id) clean the map up.
- **The main simulator window is always `BrowserWindow.fromId(1)`.** Roughly 35 call sites rely on this;
  it is created first in `createWindow()`. The editor window is opened as a child via
  `setWindowOpenHandler` intercepting `editor.html`, not via a separate `createWindow` call.
- Window geometry persists to `window-state-<name>.json` in `app.getPath("userData")`.

### Renderer (`src/app/app.js`)

Owns the global `brs` object from `brs.api.js`: `brs.initialize(deviceInfo, options)`,
`brs.subscribe("desktop", handler)`, `brs.deviceData.*`, `brs.execute/terminate/debug/sendKeyPress/...`.
Engine events (loaded/started/closed/error/debug/redraw/control) are translated into UI updates,
status bar changes (`statusbar.js`), console output, and IPC back to main.

### IPC contract (`src/app/preload.js`)

`contextBridge` exposes `window.api` with **explicit channel whitelists** — `api.send()` has one list,
`api.receive()` another. Adding an IPC channel requires editing the corresponding whitelist in
`preload.js` *and* adding the `ipcMain.on(...)` handler (main side) or `webContents.send(...)` call.
Silently dropped messages with a `console.warn` about an "invalid channel" mean the whitelist wasn't updated.

`preload.js` also intercepts keyboard events in the **capture phase** (Cmd/Ctrl+V paste, the Home key
mapped to "close app") specifically to beat `brs-engine`'s bubbling-phase handlers. That ordering is
intentional — see `matchesKey`/`convertSettingsKey`, which mirror the key-name conversion in `settings.js`.
`getKeyAction()` decides what each keydown does. While `brs-engine` has the mouse captured (pointer lock on
`#display`, enabled by `remote.mouseCapture`) it drops Home and, on macOS, Cmd chords (their keyup may never come).
Ctrl/Alt chords get a `preventDefault()`, which keeps them from the menu accelerators and the title bar mnemonics while
the engine still sees them. The Esc that releases the mouse (`createEscapeTracker()`) is always left to the engine.

### Network services (`src/server/`, all in the main process)

Each service is a module with an observer registration function (`subscribeECP`, `subscribeInstaller`,
`subscribeTelnet`, `subscribeDebugServer`, `subscribeRemoteScreen`); `src/helpers/events.js` is the single
subscriber that wires service events back into settings/status/file-loading.

- `ecp.js` — ECP REST API + ECP-2 WebSockets + SSDP discovery (port 8060). This is what makes the VS Code
  BrightScript extension detect the simulator as a real Roku.
- `installer.js` — Roku web installer clone with MD5 digest auth (default `rokudev`/`rokudev`), port 80;
  handles `dev.zip`/`dev.bpk` upload and screenshots via `busboy`.
- `telnet.js` — plain console feed, port 8085.
- `debug.js` — MicroDebugger command shell (port 8080), implements the Roku debug command set
  (`bt`, `var`, `chanperf`, `sgnodes`, `press`, `type`, …).
- `remotescreen.js` — WebRTC video feed of the display plus the viewer page (port 8090). Has no Roku
  counterpart. **Unauthenticated, so it is the one service defaulting to disabled** (`services.screen`
  is `[]`); `services.remoteAccess` is its only gate. See "Remote Screen" below.

Default ports live in `src/constants.js`, not scattered literals. Each service takes the port as an
optional trailing parameter defaulting to that constant — `enableECP(win, port)`,
`enableTelnet(win, port)`, `enableDebugServer(win, prefs, port)`, `enableRemoteScreen(win, port)`, and
`setPort()` for the installer (whose default, 80, is privileged). Integration tests rely on this to bind
ephemeral ports; don't reintroduce a hard-coded `listen(CONSTANT)`.

`updateServerStatus(service, menuItem, enabled, port)` derives the settings key from
`service.toLowerCase()`, so a service's display name must be a single lowercase-able word matching its
key — that is why Remote Screen is registered as `"Screen"` against `services.screen`, not
`"RemoteScreen"`.

The Electron-free halves live alongside: `src/server/debugHelp.js` (help text), `src/server/debugKeys.js`
(the `press` character map) and `src/helpers/digest.js` (both the server and client sides of digest auth).

### Remote Screen

Split across three processes because of one hard constraint: a TCP listener only exists in main,
`RTCPeerConnection`/`captureStream()` only in the renderer. So `src/server/remotescreen.js` owns the
sockets, `src/app/webrtc.js` owns the peer connections, and signaling is relayed over IPC between them.
**The renderer is the offerer** — it owns the track, so it knows when there is media to negotiate about.

Non-obvious pieces, all of them load-bearing:

- **Offers are only ever sent on join**, so anything that loses a `rtcViewerJoined` strands a viewer on
  a socket that never streams. Two channels close those gaps: `rtcReady` (renderer → main, sent last in
  `initRemoteScreen()`, makes main re-announce every open session) and `rtcSessionFailed` (renderer →
  main, closes the socket of a peer that failed so the page reconnects instead of holding a slot).
- **`src/app/mirror.js` is event-driven, not sampled — this requires brs-engine ≥ 2.4.0**, whose
  `setFrameNotify`/`getDisplayBuffer` shipped in that release; `package.json` pins `^2.5.0`. The guard in
  `initRemoteScreen()` turns a stale engine into one clear console error rather than a silently frozen
  stream. The engine
  repaints only when the running app draws, so a settled SceneGraph app posts *zero* frames while a busy
  one posts at 60fps. Polling was therefore both late on the first and wasteful on the second: a static
  menu app took seconds to update remotely. `brs.setFrameNotify(true)` (set while a viewer is connected,
  `false` otherwise, so an unwatched simulator pays nothing) makes the engine emit `frame` from
  `drawBufferImage()`, *after* the repaint, so the buffer always holds a complete frame.
- **Going black is a separate `cleared` event, and it must not be served from the buffer.**
  `clearDisplay()` deliberately never touches `bufferCanvas`, so after an app exits the buffer still
  holds that app's final image. A mirror that treated `cleared` as just another frame would copy it and
  leave the viewer on a screenshot of an app that had already quit; `onEngineCleared()` blanks the
  mirror instead. This asymmetry is why the engine emits two events rather than one.
- **The mirror copies `brs.getDisplayBuffer()`, not `#display`.** The visible canvas is sized to the
  window (CSS size × dpr) and `redrawDisplay()` lets it be *smaller* than the frame, so copying it
  streams a blurry upscale; it can also carry overscan guidelines. The buffer is always at the display
  mode's native resolution. A canvas of our own is still needed — `OffscreenCanvas` has no
  `captureStream()` — and keeping it sized from the display mode is what stops window resizes from
  renegotiating the track. 480p is 720×540 (4:3), not 16:9.
- **The track is captured at `captureStream(0)` and pushed with `requestFrame()`.** Letting the browser
  sample on its own clock would re-add a frame interval of latency to every update. The cost is that
  nothing reaches the encoder unless we push, so `startMirror()` pushes immediately (a viewer joining an
  idle app would otherwise sit on the overlay forever) and a 1s keepalive pushes while the app is static.
- **Cross-origin requests are refused on `/rtc-session` and `/paste`.** The local-only toggle filters by
  address, which is not enough: WebSockets are exempt from CORS and a body-only POST is a safelisted
  simple request, so a page on any site the user visits can reach loopback and be handed the live screen
  or type into the running app. A missing `Origin` is deliberately allowed — browsers always send it on
  these routes, non-browser clients legitimately omit it.
- **`/embed` is a page, because WebRTC has no stream URL.** The media is SRTP over UDP negotiated by
  the `/rtc-session` WebSocket, so there is nothing a `<video src>` could point at; embedding means an
  `<iframe>` around a chrome-less page. `signaling.js` holds the one copy of the protocol and is loaded
  *before* `remote.js`/`embed.js`, which call `window.brsSignaling` on load. The copy button's URL uses
  `deviceInfo.localIps[0]` from `/config` rather than `location.origin`, because the viewer is usually
  opened from the status bar where the origin is `localhost` — useless to whatever machine it is pasted
  into. `getLanHost()` returns `null` under local-only, since a LAN link would then point at a
  connection the service itself refuses. The status bar keeps opening `localhost`, which is correct: it
  is on this machine anyway.
- **The viewer page wears the web installer's skin, and `remote.css` is an override layer, not a theme.**
  `/css/styles.min.css` is served from `src/app/css/`, the same file port 80 uses, so the two pages read
  as one application; it has no `@font-face` or `url()` references, which is what makes it safe to hand
  to a phone with nothing else. It must be linked *first*: the skin styles bare `button` globally, so
  `remote.css` loaded before it would lose. That is also why `.btn` sets geometry only and takes colour
  from `.roku-button`. The copy-URL button's primary path is `document.execCommand("copy")`, not
  `navigator.clipboard` — the latter needs a secure context, and `http://<lan-ip>:8090` is exactly the
  case the button exists for.
- **The Utilities tab's link to the stream is rendered per request.** `installer.js` reads
  `utilities.html` and substitutes `<!--REMOTE_SCREEN_BUTTON-->`, because the button has to reflect
  whether the service is running *now* and the port it actually bound (which differs from the constant
  when port 0 was used). The URL is built from the request's `Host` header rather than localhost, so a
  phone browsing the installer is sent back to the simulator — and since that header is client-supplied
  and lands inside an `href`, `safeHostname()` validates it against an allow-list and returns `null` to
  suppress the link rather than trying to escape it.
- The service lifts `backgroundThrottling` only while someone is watching; a minimized window otherwise
  stops painting and the stream freezes on a stale frame.

### Settings (`src/helpers/settings.js`, ~2.4k lines)

Uses `@lvcabral/electron-preferences`; stored as JSON in `app.getPath("userData")`. Sections:
`simulator`, `editor`, `services`, `device`, `remote`, `display`, `audio`, `localization`, `captions`,
`peerRoku`, `deepLinking`, `externalVolume`, `customization`. Accessed with dot notation
(`settings.value("device.deviceModel")`). Most settings need three things kept in sync: the preferences
schema, `globalThis.sharedObject.deviceInfo`, and an IPC push to the renderer — the `set*`/`get*`
exports at the bottom of the file are the established pattern for that.

### Editor window

Monaco-based (`src/app/monaco.js` + `src/app/editor.js`), with BrightScript Monarch grammar,
completions, and formatting in `src/app/brightscript.js`. Monaco is bundled by
`monaco-editor-webpack-plugin` with a deliberately trimmed feature list — enabling a Monaco feature
means editing that plugin config in `build/webpack.app.config.js`.

The console panel's syntax coloring is BrightScript-aware, not the `@lvcabral/terminal` package's
generic Unix-console default: `src/app/consoleColors.js` exports `getBrsConsolePatterns(theme,
COLOR_THEMES)`, a set of `{regex, color, type, priority}` rules passed to the terminal as
`customPatterns`/`useDefaultPatterns: false`. `updateTerminal()` in `editor.js` HTML-escapes each
line (`<`/`>` → entities, every space → `&nbsp;`) *before* the patterns run, so every pattern in
`consoleColors.js` matches those literal entity strings, not raw `<`/`>`/space — and must stay
narrowly scoped (no unbounded greedy/lazy quantifiers adjacent to each other), since the terminal
resolves overlapping matches by start index first and priority only as a tie-breaker, so a wide
pattern starting earlier always wins over a more specific one nested inside it regardless of
priority. `updateTerminal()` calls `terminal.outputHTML()`, not `terminal.output()` — the latter's
"colors disabled" path re-escapes its input as untrusted text, which double-escapes the entities
already produced above. The `editor.options` checkbox is `disableConsoleColors` (disable-by-presence,
not enable-by-presence) specifically so coloring defaults to on without needing a settings migration
— `@lvcabral/electron-preferences` shallow-merges each settings group's persisted value over its
default, so an enable-flag default could never turn itself on for an existing installation.

## Conventions

- All `src/` files start with the standard copyright header block; match it in new files.
- ESM (`import`/`export`) everywhere under `src/`, except `preload.js` and `preloadKeys.js`
  (CommonJS, copied unbundled — `preloadKeys.js` holds the IPC channel whitelists and the key
  conversion that mirrors `src/helpers/keyCodes.js`) and `build/*.js` (CommonJS).
- 4-space indent in `src/` (see `.vscode/settings.json`), 2-space in `build/`. Both are enforced by
  Prettier (config block in `package.json`, ported from `brs-engine`: `tabWidth` 4, `printWidth` 120,
  `trailingComma` es5, with a `build/**/*.js` override at `tabWidth` 2) — don't hand-format.
- `eslint.config.mjs` is flat config and ports the JS-applicable half of `brs-engine`'s `.eslintrc.js`
  (the `@typescript-eslint` rules have no meaning here). `eslint-config-prettier` is last in the array
  so Prettier alone owns formatting; keep it there. Renderer globals injected by preload (`api`,
  `__setTheme`) and `electron` as an `import/core-modules` entry are declared there rather than
  suppressed at each call site. A rule that must be disabled gets an `eslint-disable-next-line` with
  the reason at the code, as in `src/helpers/hash.js`.
- LF line endings everywhere, enforced by `* text=auto eol=lf` in `.gitattributes`.
- Node builtins are imported with the `node:` prefix.

## Other AI/agent docs in this repo

`GEMINI.md` and `.github/copilot-instructions.md` describe the same architecture in more prose and are
kept in sync with the source. Prefer the source when they disagree.
