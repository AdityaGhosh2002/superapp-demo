# Architecture of the arcade demo

How the demo is put together, with screenshots of it running. The screenshots were taken from the Android app in this repository, running on an Android 14 emulator.

For the framework's own internals (the host's decorator stack, the SQL layers, the store bridge) see [the framework README](https://github.com/AdityaGhosh2002/superapp-framework#readme).

- [What runs where](#what-runs-where)
- [Starting up](#starting-up)
- [The screens](#the-screens)
- [How the mini-apps talk](#how-the-mini-apps-talk)
- [Playing one game, end to end](#playing-one-game-end-to-end)
- [Shared state through store bridges](#shared-state-through-store-bridges)
- [The shared SQL database](#the-shared-sql-database)
- [The Android app](#the-android-app)
- [Permissions](#permissions)

## What runs where

```mermaid
flowchart TB
  subgraph Phone["Android phone or emulator"]
    subgraph APK["APK: com.superapp.demo"]
      Native["MainActivity + Lynx SDK<br/>(fetches bundles with OkHttp)"]
      subgraph LynxRuntime["Lynx runtime"]
        Shell["Shell bundle<br/>(packed in the APK)"]
        FW["@superapp/framework<br/>host services + SQLite engine"]
        Mini["8 mini-app bundles<br/>(downloaded at run time)"]
      end
    end
  end

  subgraph Computer["Computer on the same network"]
    Registry["Registry server, Modern.js, :8080<br/>/api/miniapps  /api/storage  /api/database"]
    Bundles["Mini-app bundle servers<br/>:3104 - :3111, one each"]
    Data[(".data/<br/>storage + shared.sqlite")]
  end

  Shell --> FW
  Mini --> FW
  FW -- "list of mini-apps" --> Registry
  FW -- "mini-app storage,<br/>database snapshot" --> Registry
  Registry --> Data
  Native -- "lazy bundles" --> Bundles
```

Three things are deployed separately:

- **The shell** is one Lynx bundle. In the Android app it is packed into the APK.
- **Each mini-app** is its own project, built into its own bundle and served from its own port. The shell never imports one.
- **The registry server** says which mini-apps exist and where their bundles are. In this demo it also stores mini-app data and the latest copy of the SQL database, because a demo needs somewhere to keep them.

## Starting up

```mermaid
sequenceDiagram
  participant A as MainActivity
  participant S as Shell (SuperAppProvider)
  participant R as Registry :8080
  participant B as Bundle servers
  participant M as Mini-apps

  A->>S: load main.lynx.bundle from the APK
  S->>R: GET /api/miniapps
  R-->>S: 8 manifests (id, modes, permissions, tags, url)
  Note over S: home screen = widgets tagged "home"
  S->>B: download dashboard, leaderboard, promo bundles
  B-->>S: lazy bundles
  S->>M: mount each with its own host
  M->>S: host.storage.get(...), host.sql.query(...)
  S->>R: GET /api/storage, GET /api/database (first SQL use)
```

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

The framework does not own the mini-apps' state. Each mini-app has a private store in the library it prefers, and `bridgeStore` from `@superapp/framework/miniapp` connects chosen parts of it to the shell.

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
    Snap["ServerSnapshots<br/>(the demo's SnapshotStore)"]
  end
  subgraph Server["Registry server"]
    Api["/api/database"]
    File[(".data/shared.sqlite")]
  end

  HS --> Guard
  LB --> Guard
  Guard --> DB --> Engine
  DB -. "write happened" .-> LB
  Engine -- "whole file, 400 ms after the last write" --> Snap
  Snap -- "POST base64" --> Api --> File
  Api -- "GET at first use" --> Snap
```

- Queries and writes run **inside the app**, against SQLite in memory. The server is never asked to run SQL; it stores and returns one file. That is why the inspector shows queries taking about a millisecond.
- The server checks that what it receives starts with the SQLite file header and replaces the file atomically. The file opens in any SQLite tool.
- If the snapshot cannot be loaded when the app starts, the engine refuses to run rather than start empty and overwrite the saved data.
- The engine is created by a function marked `'background only'` ([shell/src/sharedDatabase.ts](../shell/src/sharedDatabase.ts)), which keeps SQLite out of the thread that draws.

Limits worth knowing: the whole database is in memory and saved whole, so this suits small data; two phones sharing one server file would overwrite each other (last save wins); and any mini-app with the `sql` permission can read every table.

## The Android app

[android/](../android) is a small native project (Java, Gradle) that hosts the shell with the Lynx SDK 4.2.

```mermaid
flowchart LR
  subgraph Build["npm run apk"]
    B1["rspeedy build<br/>shell/dist/main.lynx.bundle"] --> B2["Gradle copyShellBundle<br/>into APK assets"] --> B3["assembleDebug"] --> B4["android/dist/app-debug.apk"]
  end
  subgraph Run["At run time"]
    R1["DemoApplication<br/>starts Lynx, Fresco, services"] --> R2["MainActivity<br/>builds a LynxView"]
    R2 --> R3["BundleSource<br/>assets, or http for the 'bundle' extra"]
    R2 --> R4["resource fetchers<br/>download mini-app lazy bundles"]
    R2 --> R5["XElement behaviours<br/>&lt;webview&gt; for the games"]
  end
```

- The shell is loaded from the APK's assets, so the app opens without a dev server.
- Mini-app bundles are fetched over HTTP by the fetchers `MainActivity` registers with Lynx. They are not in the APK, so a mini-app can be redeployed alone.
- `adb shell am start -n com.superapp.demo/.MainActivity --es bundle <url>` loads another shell from a URL instead.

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
