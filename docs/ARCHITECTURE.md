# Architecture of the arcade demo

How the demo is put together, with screenshots of it running. The screenshots were taken from the Android app in this repository, running on an Android 14 emulator.

For the framework's own internals (the host's decorator stack, the SQL layers, the store bridge) see [the framework README](https://github.com/AdityaGhosh2002/lynx-superapp#readme).

- [What runs where](#what-runs-where)
- [Starting up](#starting-up)
- [The screens](#the-screens)
- [How the mini-apps talk](#how-the-mini-apps-talk)
- [Playing one game, end to end](#playing-one-game-end-to-end)
- [Shared state through store bridges](#shared-state-through-store-bridges)
- [The shared SQL database](#the-shared-sql-database)
- [Working offline](#working-offline)
- [The Android app](#the-android-app)
- [Permissions](#permissions)

## What runs where

```mermaid
flowchart TB
  subgraph Phone["Android phone or emulator (Android 8.0+)"]
    subgraph APK["APK: com.superapp.demo"]
      Native["MainActivity + Lynx SDK<br/>fetches bundles, keeps a copy of each"]
      Modules["Native modules<br/>SuperAppStorage, SuperAppNetwork"]
      Files[("App files<br/>bundles, storage, database")]
      subgraph LynxRuntime["Lynx runtime"]
        Shell["Shell bundle<br/>(packed in the APK)"]
        FW["lynx-superapp<br/>host services + SQLite engine"]
        Mini["8 mini-app bundles<br/>(downloaded at run time)"]
      end
    end
  end

  subgraph Computer["Computer on the same network"]
    Registry["Registry server, Modern.js, :8080<br/>/api/miniapps"]
    Bundles["Mini-app bundle servers<br/>:3104 - :3111, one each"]
    Artifacts["Artifact server, :8090<br/>released bundles, by version"]
  end

  Shell --> FW
  Mini --> FW
  FW -- "list of mini-apps" --> Registry
  FW -- "storage, database,<br/>saved list" --> Modules --> Files
  Native -- "lazy bundles" --> Bundles
  Native -- "released bundles<br/>(?channel= lists)" --> Artifacts
  Native --> Files
```

Three things are deployed separately:

- **The shell** is one Lynx bundle. In the Android app it is packed into the APK.
- **Each mini-app** is its own project, built into its own bundle and served from its own port. The shell never imports one.
- **The registry server** says which mini-apps exist and where their bundles are. With `?channel=staging` it lists fixed releases from a channel, served by the artifact server, instead of the dev servers (see [Releases](#releases)).

The app keeps everything it needs to run on the phone: a copy of each mini-app bundle it has loaded, the last mini-app list, mini-app storage and the SQL database. That is what lets it work offline (see [Working offline](#working-offline)). In Lynx Explorer, which has none of the app's native modules, mini-app storage and the database go to the registry server instead (`/api/storage`, `/api/database`, kept in `registry/.data/`).

## Starting up

```mermaid
sequenceDiagram
  participant A as MainActivity
  participant S as Shell (SuperAppProvider)
  participant D as Phone storage
  participant R as Registry :8080
  participant B as Bundle servers
  participant M as Mini-apps

  A->>S: load main.lynx.bundle from the APK
  S->>R: GET /api/miniapps
  R-->>S: 8 manifests (id, version, modes, permissions, tags, url)
  S->>D: save the list (for offline starts)
  Note over S: home screen = widgets tagged "home"
  S->>A: lazy bundles for dashboard, leaderboard, promo (url?v=version)
  A->>B: download, and keep a copy on the phone
  A-->>S: bundles
  S->>M: mount each with its own host
  M->>S: host.storage.get(...), host.sql.query(...)
  S->>D: storage reads, database file (first SQL use)
```

Offline, the same steps run against the phone: the registry fetch fails and the saved list is used, and each bundle request is answered with the kept copy.

## The screens

### Home

<img src="screenshots/01-home.png" width="300" alt="Home screen">

The shell draws only the title bar and the "Host calls" button. The rest is three embedded mini-apps, in registry order: **dashboard** (the game library, built from `host.catalog.list()` filtered by the `game` tag), **leaderboard** (top three from SQL) and **promo** (a banner with no permissions).

### Arcade page

<p>
  <img src="screenshots/02-arcade-snake.png" width="300" alt="Snake">
  <img src="screenshots/03-arcade-dodge.png" width="300" alt="Dodge">
</p>

Tapping Play calls `host.open('arcade', { game })`. The **arcade** mini-app is a route page that owns no game logic. It composes three other mini-apps with the framework's `Embed` component:

```mermaid
flowchart TB
  subgraph ShellPage["Shell: header with Back"]
    subgraph Arcade["arcade (route) - permissions: catalog, embed"]
      HS["highscore (embedded)<br/>live score + best"]
      Game["snake or dodge (embedded)<br/>a web page in a &lt;webview&gt;"]
      Ctl["controller (embedded)<br/>d-pad or left/right keys"]
    end
  end
```

Snake is an open-source keyboard game, unmodified. The same page runs Dodge by changing one parameter, and the controller picks its layout from the game's registry `meta.controls`.

### Score history and stats

<p>
  <img src="screenshots/04-score-history.png" width="300" alt="Score history">
  <img src="screenshots/05-stats.png" width="300" alt="Stats">
</p>

Two mini-apps count the same games independently: **highscore** (Zustand) keeps bests and recent scores, **dashboard** (Redux) keeps plays, bests and averages. Both learn about a finished game from the same `game:over` event.

### Leaderboard

<img src="screenshots/06-leaderboard.png" width="300" alt="Leaderboard">

Every row comes from a SQL query on the shared `plays` table, which the highscore mini-app writes. The leaderboard has no store of its own.

### Host calls inspector

<img src="screenshots/07-host-calls.png" width="300" alt="Host call inspector">

The shell passes `traceHostCalls` as a host decorator, so every call any mini-app makes is recorded: who called, what, whether it was allowed, and for SQL the statement text and how long it took. This is the shell's code; no mini-app knows it is being traced.

### Releases screen

<img src="screenshots/13-releases.png" width="300" alt="Releases screen">

The "Releases" button shows what the shell is running: its own version and host API version, the sequence of the registry list, each mini-app with the release that runs and why (listed, a fallback after failures, or unavailable), and the latest telemetry events. See [Releases](#releases).

## How the mini-apps talk

No mini-app imports another. Every arrow below goes through the host.

```mermaid
flowchart LR
  controller -- "event input:key" --> game["snake / dodge"]
  game -- "state game:score" --> highscore
  game -- "event game:over" --> highscore
  game -- "event game:over" --> dashboard
  highscore -- "SQL INSERT INTO plays" --> db[("shared database")]
  db -- "SQL SELECT (live)" --> leaderboard
  dashboard -- "open arcade" --> arcade
  promo -- "open arcade" --> arcade
  arcade -- "Embed" --> highscore
  arcade -- "Embed" --> game
  arcade -- "Embed" --> controller
```

| Channel | Name | Written by | Read by |
|---|---|---|---|
| Event | `input:key` `{ key, phase }` | controller | the running game |
| Shared state | `game:score` (number) | the running game | highscore |
| Event | `game:over` `{ game, score }` | the running game | highscore, dashboard |
| SQL table | `plays(id, game, score, played_at)` | highscore | leaderboard |
| Navigation | `open('arcade', { game })` | dashboard, promo | arcade |

Adding a third game means adding a registry entry tagged `game` that follows the first three rows. Nothing else changes.

## Playing one game, end to end

```mermaid
sequenceDiagram
  actor Player
  participant C as controller
  participant G as snake (web view)
  participant H as host (events, state, sql)
  participant HS as highscore (Zustand)
  participant D as dashboard (Redux)
  participant L as leaderboard

  Player->>C: taps the up key
  C->>H: events.emit("input:key", {key: "ArrowUp"})
  H->>G: useHostEvent handler
  G->>G: keyPressScript runs in the page as a real keydown
  G->>H: page posts a score message, state.set("game:score", 3)
  H->>HS: bridge consume: setCurrent(3)
  Note over G: snake hits the wall
  G->>H: events.emit("game:over", {game: "snake", score: 3})
  H->>HS: bridge on: record(), toast if a new best
  H->>D: bridge on: dispatch(gameFinished)
  HS->>H: sql.batch([CREATE TABLE IF NOT EXISTS plays, INSERT])
  H->>L: sql subscribers notified
  L->>H: useSqlQuery runs its SELECTs again
```

## Shared state through store bridges

The framework does not own the mini-apps' state. Each mini-app has a private store in the library it prefers, and `bridgeStore` from `lynx-superapp/miniapp` connects chosen parts of it to the shell.

```mermaid
flowchart LR
  subgraph HSapp["highscore mini-app"]
    Z["Zustand store<br/>current, byGame"]
  end
  subgraph Dapp["dashboard mini-app"]
    Rx["Redux store<br/>games, recent"]
  end
  subgraph Shell["Shell"]
    State["host.state<br/>game:score"]
    Bus["host.events<br/>game:over"]
    Store1["host.storage (highscore's)"]
    Store2["host.storage (dashboard's)"]
  end

  State -- "bridgeStore consume" --> Z
  Bus -- "bridgeStore on" --> Z
  Bus -- "bridgeStore on" --> Rx
  Z -- "persist" --> Store1
  Rx -- "persist" --> Store2
```

- [miniapps/highscore/src/store.ts](../miniapps/highscore/src/store.ts): `consume` follows the live score, `on` records finished games.
- [miniapps/dashboard/src/store.ts](../miniapps/dashboard/src/store.ts): `on` turns `game:over` into a Redux action.
- The embedded widget and the full page of a mini-app are two instances of the same bundle, so they read the same store. The bridge is connected once and never disconnected, so games are counted even while the score screens are closed.
- `host.storage` is private per mini-app: both use it, and neither can see the other's keys.

The examples repository shows the third direction, `publish` (store to shared state), in its wallet mini-app.

## The shared SQL database

```mermaid
flowchart TB
  subgraph App["In the app"]
    HS["highscore<br/>host.sql.batch(INSERT)"]
    LB["leaderboard<br/>useSqlQuery(SELECT)"]
    Guard["PermissionGuard: needs 'sql'"]
    DB["SqlDatabase<br/>one call at a time, notifies after writes"]
    Engine["SqliteEngine<br/>SQLite in JavaScript, statement cache"]
    Snap["StorageSnapshots<br/>over NativeStorage"]
    Mod["SuperAppStorage module"]
    File[("files/superapp-storage<br/>on the phone")]
  end

  HS --> Guard
  LB --> Guard
  Guard --> DB --> Engine
  DB -. "write happened" .-> LB
  Engine -- "whole file, 400 ms after the last write" --> Snap
  Snap --> Mod --> File
  File -- "read at first use" --> Mod
```

- Queries and writes run **inside the app**, against SQLite in memory. That is why the inspector shows queries taking about a millisecond, and why the leaderboard works offline.
- The database file is encrypted (`EncryptedSnapshots` with `NativeCipher`, the key in the Android Keystore), then saved on the phone through the app's storage module, written to a temporary file and then swapped in, so a crash mid-save never leaves half a file.
- If the saved file cannot be loaded or decrypted when the app starts, the engine refuses to run rather than start empty and overwrite the saved data.
- The engine is created by a function marked `'background only'` ([shell/src/sharedDatabase.ts](../shell/src/sharedDatabase.ts)), which keeps SQLite out of the thread that draws. The same function picks the registry server instead (`ServerSnapshots`) when the app has no storage module, as in Lynx Explorer.

Limits worth knowing: the whole database is in memory and saved whole, so this suits small data; the data lives on one phone and is not synced anywhere; and any mini-app with the `sql` permission can read every table.

## Working offline

A recording of the whole flow, and a step-by-step walkthrough, are in [OFFLINE.md](OFFLINE.md).

<p>
  <img src="screenshots/08-offline-home.png" width="230" alt="Home screen in airplane mode">
  <img src="screenshots/09-offline-not-opened.png" width="230" alt="A game never opened, offline">
  <img src="screenshots/10-back-online-updated.png" width="230" alt="Back online with an updated banner">
</p>

Left: restarted in airplane mode, everything from the phone. Middle: Snake had never been opened, so it says so, while the rest of the page loads from the phone (recorded before preloading; Snake is now preloaded). Right: back online; Snake loaded by itself and Promo shows a version deployed while the phone was offline (a test change).

```mermaid
sequenceDiagram
  participant N as Android (connectivity)
  participant A as MainActivity / BundleSource
  participant S as Shell (RegistrySync)
  participant R as Registry
  participant V as MiniAppView (Snake)

  Note over N,V: Offline
  S->>R: GET /api/miniapps
  R--xS: fails
  S->>S: saved list, online = false, retry in 15 s, then back off
  V->>A: snake bundle?v=0.1.0
  A--xV: no network, no kept copy: "not available offline"
  Note over N,V: Connection back
  N->>A: network callback
  A->>S: global event superapp:network {online: true}
  S->>R: GET /api/miniapps (at once)
  R-->>S: fresh list (promo now 0.1.1)
  S->>S: online = true, generation + 1
  S->>V: generation changed: retry
  V->>A: snake bundle?v=0.1.0
  A-->>V: fetched and kept
  Note over S: promo's URL is now ?v=0.1.1, so it is fetched fresh
```

The rules:

- **The shell is offline** when Android reports no connection, or when the registry cannot be reached even though Android says it is online (the server is down). Either way the banner shows and the framework retries.
- **Mini-apps work offline once they have been opened or preloaded** on this phone. Entries marked `preload: true` in the registry are downloaded as soon as the app gets the list, which on a fresh install is the first launch with a connection.
- **Updates arrive by version.** Bundle URLs carry the mini-app's version, so a version bumped in the registry gives a new URL that is fetched fresh, and the kept copy is replaced on the next successful fetch.

## The Android app

[android/](../android) is a small native project (Java, Gradle) that hosts the shell with the Lynx SDK 4.2. It runs on Android 8.0 (API 26) and newer.

```mermaid
flowchart LR
  subgraph Build["npm run apk"]
    B1["rspeedy build<br/>shell/dist/main.lynx.bundle"] --> B2["Gradle copyShellBundle<br/>into APK assets"] --> B3["assembleDebug"] --> B4["android/dist/app-debug.apk"]
  end
  subgraph Run["At run time"]
    R1["DemoApplication<br/>starts Lynx, registers native modules"] --> R2["MainActivity<br/>builds a LynxView"]
    R2 --> R3["BundleSource<br/>assets; http with a kept copy"]
    R2 --> R4["resource fetchers<br/>mini-app lazy bundles via BundleSource"]
    R2 --> R5["XElement behaviours<br/>&lt;webview&gt; for the games"]
    R2 --> R6["Connectivity<br/>sends superapp:network"]
  end
```

| File | Role |
|---|---|
| `DemoApplication.java` | Starts Lynx and its services; registers the `SuperAppStorage`, `SuperAppNetwork`, `SuperAppIntegrity` and `SuperAppNavigation` native modules |
| `MainActivity.java` | The one screen: a `LynxView` running the shell, its bundle fetchers, the connectivity events and hardware Back; tears them down in order. Sends `superapp:bundle` after each bundle fetch (url, network or kept copy, ok, bytes, time, error) for the shell's telemetry |
| `BundleSource.java` | Reads bundles from assets or over HTTP (3 s connect timeout, 20 MB at most, 4 at a time, one download per URL). It checks each bundle against its `sha256=` digest, refuses empty or HTML answers, and keeps bundles in `files/bundles` (100 MB / 64 files). Preloaded bundles are pinned in `bundle-pins.properties`, and each mini-app's known-good release in `bundle-good.properties`; both are evicted last, the rest least recently used first. Kept files are named by a hash of the bundle URL without its query, then of the full URL, so every version of one mini-app shares a prefix and can be deleted together. It uses the kept copy when the network fails, but not after a 401, 403, 404 or 410. At most 64 loads wait at once; more are refused. |
| `SuperAppStorageModule.java` | Key-value storage, one file per key in `files/superapp-storage`, written atomically; read and write errors reach the shell instead of looking like a missing key |
| `SuperAppBundlesModule.java` | Queues preloads: `BundleSource` fetches and keeps a bundle without running it, one at a time, skipping bundles it already keeps with a matching digest. `keep(url)` pins a known-good release; `forget(url)` deletes every kept version of a revoked mini-app |
| `SuperAppCryptoModule.java` | Encrypts and decrypts the database and storage with AES-256-GCM keys in the Android Keystore, created on first use and reused after. A key Android has invalidated is deleted and replaced on the next save. |
| `SuperAppIntegrityModule.java` | Verifies the registry's ECDSA P-256 signature with the public key in `assets/superapp-keys` |
| `SuperAppNavigationModule.java`, `BackRouter.java` | Lets the shell take hardware Back while a mini-app page is open, and sends it the `superapp:back` event |
| `SuperAppNetworkModule.java`, `Connectivity.java` | Whether the phone is online (a validated connection, not just a joined Wi-Fi), and a callback when that changes |

- The shell is loaded from the APK's assets, so the app opens without a dev server.
- Mini-app bundles are not in the APK, so a mini-app can be redeployed alone.
- In debug builds only, `adb shell am start -n com.superapp.demo/.MainActivity --es bundle <url>` loads another shell from a URL instead.
- Plain HTTP is allowed only in debug builds (`src/debug/res/xml/network_security_config.xml`); release builds need HTTPS.
- Release builds are shrunk with R8 ([proguard-rules.pro](../android/app/proguard-rules.pro) keeps the Lynx classes its native code calls). The `staging` build type is a release build that trusts the dev CA from `npm run tls` (`src/staging/res/xml/network_security_config.xml`).

## Releases

```mermaid
flowchart LR
  CLI["npm run release<br/>publish, promote, rollback,<br/>disable, revoke"] --> CH[("registry/.releases<br/>channels/*.json<br/>artifacts/id/version-digest")]
  CH --> REG["Registry<br/>/api/miniapps?channel=staging<br/>signed, sequence goes up"]
  CH --> ART["Artifact server :8090"]
  REG --> SH["Shell<br/>ReleaseManager picks a release"]
  SH -- "bundle URL with sha256" --> ART
  SH -- "telemetry" --> LOG["Releases screen,<br/>Logcat [superapp] lines"]
```

- A channel file holds, per mini-app, the current release, earlier ones, a status (active, disabled, revoked, deprecated) and an audit log. The registry lists the current release with up to three earlier ones as `fallbacks`.
- In the shell, the framework's `ReleaseManager` picks the release to run: the listed one if this shell (1.0.0, host API 1.1) can run it and it has not failed three starts in a row, otherwise the newest fallback that can, preferring the last known-good one. A release becomes known good after 5 seconds up or on `host.ready()`.
- Every decision and load is reported as telemetry: the shell keeps the last 100 events for the Releases screen and logs each one to Logcat, which is what the Android deploy tests ([scripts/e2e/android.mjs](../scripts/e2e/android.mjs)) read.
- `npm run check` holds every team to [guardrails.json](../guardrails.json): owners, permissions, bundle size budgets and event topic namespaces.

## Trust

```mermaid
flowchart LR
  K["npm run keys<br/>registry/.keys"] -- private key --> R["Registry<br/>signs the list, adds bundle digests"]
  K -- public key --> A["APK assets<br/>superapp-keys"]
  R -- signed list --> S["Shell<br/>SignedRegistryClient"]
  A --> I["SuperAppIntegrity<br/>verifies the signature"]
  S <--> I
  S -- bundle URL with sha256 --> B["BundleSource<br/>checks the bytes"]
```

- The shell accepts a list only if its signature verifies, it has not expired, and its sequence number is not lower than the last one seen, so an old list cannot be replayed.
- Every entry must be complete and valid, with a unique id, or the whole list is refused. Mini-apps are given frozen copies of the list.
- Every bundle URL carries the digest from the signed list, and the Android app checks the bytes before it runs or keeps them.

## Permissions

What each mini-app declares in [registry/shared/registry.ts](../registry/shared/registry.ts). The framework refuses anything else.

| Mini-app | Modes | Permissions | Tags |
|---|---|---|---|
| dashboard | embedded, route | catalog, events, storage | home |
| leaderboard | embedded, route | catalog, sql | home |
| promo | embedded | none | home |
| arcade | route | catalog, embed | |
| snake | embedded | events, state | game |
| dodge | embedded | events, state | game |
| controller | embedded | events | |
| highscore | embedded, route | catalog, events, sql, state, storage, toast | |
