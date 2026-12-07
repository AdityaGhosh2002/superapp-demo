# Super-app demo: an arcade

A small arcade super app built on [`lynx-superapp`](https://github.com/AdityaGhosh2002/lynx-superapp#readme): a Lynx **shell**, a Modern.js **registry** server, eight independently built **mini-apps**, and a native **Android app**.

Its job is to show the framework doing real work: an open-source HTML5 game runs unmodified in one mini-app, another mini-app is its on-screen keyboard, others keep the scores, and none of them imports another.

<p>
  <img src="docs/screenshots/01-home.png" width="230" alt="Home screen">
  <img src="docs/screenshots/02-arcade-snake.png" width="230" alt="Snake in the arcade page">
  <img src="docs/screenshots/06-leaderboard.png" width="230" alt="Leaderboard">
</p>

**[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** has all the screenshots and the diagrams: how the pieces are deployed, how the mini-apps talk, and how shared state and SQL flow.

## What is in here

| Folder | What it is | Port |
|---|---|---|
| `shell/` | The Lynx shell: home screen, page header, toast, and a host-call inspector | dev server |
| `registry/` | Modern.js server: the mini-app list, mini-app storage, and the database snapshot | 8080 |
| `miniapps/dashboard` | Game library on the home screen, stats page. **Redux** store, bridged | 3109 |
| `miniapps/leaderboard` | Top scores, read from the **shared SQL database** | 3111 |
| `miniapps/promo` | A banner with no permissions: it can only navigate | 3110 |
| `miniapps/arcade` | The play page: composes a game, the score bar and the controller with `Embed` | 3108 |
| `miniapps/snake` | An open-source snake game ([CC0](miniapps/snake/src/vendor/README.md)), unmodified, in a web view | 3104 |
| `miniapps/dodge` | A second game, written for this demo | 3107 |
| `miniapps/controller` | On-screen keys that stand in for a keyboard | 3105 |
| `miniapps/highscore` | Live score bar and score history. **Zustand** store, bridged; writes the SQL `plays` table | 3106 |
| `android/` | Native Android app that hosts the shell with the Lynx SDK | |

## How it uses the framework

### The shell

[shell/src/index.tsx](shell/src/index.tsx) passes everything it customises to `SuperAppProvider`; the framework is not edited:

```tsx
<SuperAppProvider
  user={DEMO_USER}
  storage={new ServerStorage(storageUrl)}          // StorageAdapter: mini-app storage on the server
  sql={() => createSharedDatabase(databaseUrl)}    // SqlEngine: SQLite in the app
  decorators={[recordHostCalls]}                   // traces every host call for the inspector
  renderLoading={renderLoading}
  renderError={renderError}
>
```

The registry URL is injected at build time by `defineShellConfig()`. The home screen shows the widgets the registry tags `home`; everything else is opened by the mini-apps themselves.

### Shared state through store bridges

Each mini-app keeps its own store in its own library and uses the framework's `bridgeStore` to connect it to the shell.

| Mini-app | Store | Crosses the bridge |
|---|---|---|
| `highscore` ([store.ts](miniapps/highscore/src/store.ts)) | Zustand | **consumes** shared state `game:score` (live score); **listens** to event `game:over` |
| `dashboard` ([store.ts](miniapps/dashboard/src/store.ts)) | Redux | **listens** to event `game:over`, dispatches `gameFinished` |
| `snake`, `dodge` | none | write `host.state.set('game:score', n)`, emit `game:over` |
| `controller` | none | emits `input:key`; the running game listens with `useHostEvent` |

```ts
// miniapps/highscore/src/store.ts
bridgeStore(host, scoreStore, {
  consume: { 'game:score': (value) => scoreStore.getState().setCurrent(Number(value) || 0) },
  on: {
    'game:over': (payload) => {
      logPlay(host, game, points);                         // SQL, below
      if (scoreStore.getState().record(game, points)) host.toast(`New high score: ${points}`);
    },
  },
});
```

The highscore and dashboard mini-apps each keep their own tally from the same event, in different libraries, and neither reads the other's data. Each persists its store in its private `host.storage`.

### The shared SQL database

- **Engine**: [shell/src/sharedDatabase.ts](shell/src/sharedDatabase.ts) creates the framework's `SqliteEngine`, so SQLite runs inside the app and queries make no network call. Its `SnapshotStore` posts the database file to the registry server (`/api/database`), which only stores it in `registry/.data/shared.sqlite`.
- **Writer**: `highscore` inserts one row per finished game with `host.sql.batch` into `plays(id, game, score, played_at)`.
- **Reader**: `leaderboard` uses `useSqlQuery` for the top scores and per-game totals. It re-queries automatically when a game ends, and its "Clear the leaderboard" button is a `host.sql.run('DELETE ...')`.

```tsx
// miniapps/leaderboard/src/App.tsx
const top = useSqlQuery<TopRow>(host, TOP, [mode === 'embedded' ? 3 : 10]);
```

Only mini-apps whose registry entry lists `sql` can touch the database; the `plays` table is the contract between the two.

## Running it

Requires Node and npm. The framework, [`lynx-superapp`](https://www.npmjs.com/package/lynx-superapp), is installed from npm like any other dependency.

```sh
npm install
npm run services     # registry on :8080 and the eight mini-app bundles on :3104-3111
npm run shell        # in a second terminal: shell dev server, prints a QR code
```

Scan the QR code with [Lynx Explorer](https://lynxjs.org/guide/start/quick-start.html) on a phone on the same Wi-Fi (the web view games need Lynx 4.0 or newer), or build the Android app.

```sh
npm run build        # builds all ten projects
npm test             # 10 tests: the two games run in a fake page through the keyboard bridge
```

### The Android app

```sh
npm run apk          # builds the shell, then android/dist/app-debug.apk
adb install -r android/dist/app-debug.apk
```

Needs JDK 17 or newer and the Android SDK (platform 35). Create `android/local.properties` with `sdk.dir=<path to the SDK>`; opening `android/` in Android Studio does this for you. If the project folder is synced (OneDrive, Dropbox), also add `build.dir=<a folder outside it>` to avoid locked build files.

The shell bundle is packed into the APK; mini-apps are still downloaded at run time, so `npm run services` must be running on the computer whose address was baked into the shell at build time, and a mini-app can be changed without a new APK.

The app can also load a different shell from a URL, which is how the examples repository is run in it:

```sh
adb shell am start -n com.superapp.demo/.MainActivity --es bundle http://<computer>:3000/main.lynx.bundle
```

### Trying a local change to the framework

With the framework repository cloned next to this one:

```sh
npm install ../lynx-superapp --install-links   # a copy of the local checkout
npm install lynx-superapp@^0.1.0               # back to the published version
```

## What has been verified

On the Android emulator (Android 14, x86_64) with the APK built here: the home screen, both games with the on-screen controller, live scores, high-score toasts, the stats page, the SQL leaderboard, data surviving an app restart, and updating a mini-app without rebuilding the APK. It has not been run on a physical phone or on iOS, and the query times in the screenshots are laptop speeds.

Everything here is demo-grade: the signed-in user is hard-coded, the registry server has no authentication, and the app allows plain HTTP.
