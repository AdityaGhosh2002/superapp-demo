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
| `registry/` | Modern.js server: the mini-app list; also mini-app storage and the database where the app cannot keep them (Lynx Explorer) | 8080 |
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
const storage = new NativeStorage({ fallback: new ServerStorage(storageUrl) });
const registry = new CachedRegistryClient(new HttpRegistryClient(registryUrl), new NativeStorage());

<SuperAppProvider
  registry={registry}                              // saves the last mini-app list for offline use
  user={DEMO_USER}
  storage={storage}                                // on the phone; on the server where the app has no storage
  network={new NativeNetworkStatus()}              // hears when the connection comes and goes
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

- **Engine**: [shell/src/sharedDatabase.ts](shell/src/sharedDatabase.ts) creates the framework's `SqliteEngine`, so SQLite runs inside the app and queries make no network call. In the Android app the database file is saved on the phone (`StorageSnapshots` over `NativeStorage`); in Lynx Explorer, which cannot keep files, it is posted to the registry server (`/api/database`), which stores it in `registry/.data/shared.sqlite`.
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

The Android unit tests (the bundle cache's eviction order and digests) run with `./gradlew testDebugUnitTest` in `android/`. [CI](.github/workflows/ci.yml) runs the web build and tests, and on a second job the Android unit tests and the debug and release builds.

### Working offline

In the Android app the demo keeps working without a connection, on what the phone saw last. **[Watch the recording and read how it works step by step](docs/OFFLINE.md).**

<p>
  <img src="docs/screenshots/08-offline-home.png" width="230" alt="Home screen in airplane mode">
  <img src="docs/screenshots/09-offline-not-opened.png" width="230" alt="A game never opened, offline">
  <img src="docs/screenshots/10-back-online-updated.png" width="230" alt="Back online with an updated banner">
</p>

- **Left: restarted in airplane mode.** The mini-app list, the mini-apps and the scores all come from the phone, and the shell says when the list was fetched.
- **Middle: a mini-app never opened before.** The arcade page, the score bar and the controller load from the phone; Snake had never been opened, so the shell says it is not available offline instead of showing a broken screen. These screenshots predate preloading: today Snake is preloaded, so this message appears only for a mini-app that is neither preloaded nor opened.
- **Right: back online.** Within seconds the banner goes, Snake loads by itself, and Promo shows the new version deployed while the phone was offline (this test changed its text and bumped its version in the registry to 0.1.1).

How the parts split the work:

| Part | Does |
|---|---|
| `lynx-superapp` | saves the mini-app list, knows when the shell is offline, retries with back-off (15 s, doubling to 2 min) and when the phone reconnects, retries failed mini-apps, loads a mini-app whose version changed, preloads marked mini-apps, encrypts the database and mini-app storage, clears data it cannot decrypt |
| Shell ([index.tsx](shell/src/index.tsx), [App.tsx](shell/src/App.tsx)) | chooses device storage, shows the offline banner, the "not available offline" message and the notice when saved data was cleared |
| Android app ([android/](android/app/src/main/java/com/superapp/demo)) | `SuperAppStorage`, `SuperAppNetwork`, `SuperAppBundles` and `SuperAppCrypto` native modules, the `superapp:network` event, and a bundle fetcher that checks each bundle's digest, keeps it, preloads on request (preloaded copies are evicted last), and uses the kept copy when the network fails |

To deploy a new version of a mini-app, rebuild it and bump its `version` in [registry/shared/registry.ts](registry/shared/registry.ts): phones pick it up the next time they reach the registry.

### The Android app

```sh
npm run apk          # builds the shell, then android/dist/app-debug.apk
adb install -r android/dist/app-debug.apk
```

Runs on Android 8.0 and newer. Building needs JDK 17 or newer and the Android SDK (platform 35). Create `android/local.properties` with `sdk.dir=<path to the SDK>`; opening `android/` in Android Studio does this for you. If the project folder is synced (OneDrive, Dropbox), also add `build.dir=<a folder outside it>` to avoid locked build files.

The shell bundle is packed into the APK; mini-apps are downloaded at run time from the computer whose address was baked into the shell at build time, so a mini-app can be changed without a new APK. `npm run services` must be running there the first time each mini-app is opened; after that the phone has its own copy.

The app keeps its data on the phone, so scores saved on the registry server by an older build (or by Lynx Explorer) do not appear in it.

A debug build can also load a different shell from a URL, which is how the examples repository is run in it. Release builds ignore this extra, so another app cannot swap the shell.

```sh
adb shell am start -n com.superapp.demo/.MainActivity --es bundle http://<computer>:3000/main.lynx.bundle
```

Hardware Back closes the open mini-app page first, and leaves the app only from the home screen.

### Signed mini-app list

The Android app accepts only a mini-app list signed by the registry, and runs only bundles whose bytes match the digest that list gives for them. That holds even over plain HTTP.

- `npm run keys` (run for you by `npm run apk` and by the registry's `dev` script) creates an ECDSA P-256 pair in `registry/.keys/`. The folder is git-ignored. Never commit the private key.
- The registry ([miniapps.ts](registry/api/lambda/miniapps.ts)) signs each answer with the private key. It adds an `integrity` digest for each built bundle and leaves out mini-apps that have not been built.
- The APK carries the public key in `assets/superapp-keys/demo-1.public.pem`. `SuperAppIntegrity` verifies the signature natively. [BundleSource.java](android/app/src/main/java/com/superapp/demo/BundleSource.java) checks each bundle's SHA-256 before it runs or keeps it, both for fresh downloads and for kept copies.
- A list that is tampered with, expired, or older than one already seen is refused. The shell then says the list could not be used. A bundle that does not match its digest fails alone; the other mini-apps keep working.
- To rotate the key, delete `registry/.keys`, then run `npm run apk` again and reinstall the app.

Lynx Explorer has no verifier module, so there the shell uses the plain unsigned list.

### Preloading and encrypted data

<img src="docs/screenshots/11-offline-preloaded.png" width="230" align="right" alt="Snake running offline on a fresh install, never opened">

**Preloading.** The arcade page and everything on it (`arcade`, `snake`, `dodge`, `controller`, `highscore`) have `preload: true` in [registry/shared/registry.ts](registry/shared/registry.ts). On the first launch after install, as soon as the signed list arrives, the app downloads those bundles in the background, one at a time, with the same digest checks as when a bundle is opened. The home widgets need no flag because they load on every launch. Preloaded bundles are pinned: when the bundle cache is full (100 MB or 64 files), they are the last to go. The screenshot shows a fresh install restarted in airplane mode: Snake runs although nobody had opened it.

Android runs no app code at install time, so "at install" means the first launch with a connection.

**Encrypted database.** The shared SQLite database is encrypted before it is written to the phone. [SuperAppCryptoModule.java](android/app/src/main/java/com/superapp/demo/SuperAppCryptoModule.java) creates an AES-256 key in the Android Keystore the first time the database is saved, under the alias `superapp-database`, and reuses it after. The key never leaves the Keystore; JavaScript only sees the database itself and the encrypted bytes. Each save uses AES-GCM with a fresh IV, so a changed file fails to decrypt instead of loading wrong data. A database saved by an older, unencrypted build is encrypted the first time it loads.

**Encrypted storage.** Mini-app storage (scores, settings) and the saved mini-app list are encrypted too, with a second key, `superapp-storage` ([index.tsx](shell/src/index.tsx), using the framework's `EncryptedStorage`). Values saved by an older build are encrypted the first time they are read. In Lynx Explorer and the browser, where there is no Keystore, values stay plain.

Uninstalling the app deletes the keys along with the data, and backups are off, so encrypted data never lands on a device without its key.

<img src="docs/screenshots/12-data-reset.png" width="230" align="right" alt="Notice that some saved data was cleared">

**When a key is lost.** Android can invalidate a Keystore key, for example after a security change on the device. The crypto module then deletes the old key and creates a new one for the next save. Data saved under the old key can no longer be read, so the shell clears it instead of failing ([dataResets.ts](shell/src/dataResets.ts)) and tells the user what went. The mini-app list is fetched again; scores and the database start empty. The screenshot shows this after the stored files were damaged on purpose.

<br clear="right">

### Release builds

`assembleRelease` signs with a keystore given by the `SUPERAPP_KEYSTORE`, `SUPERAPP_KEYSTORE_PASSWORD`, `SUPERAPP_KEY_ALIAS` and `SUPERAPP_KEY_PASSWORD` environment variables or Gradle properties. Release builds allow HTTPS only; plain HTTP to the dev servers is allowed only in debug builds. R8 shrinks and obfuscates release builds. Lynx's native code calls back into its Java classes by name, so [proguard-rules.pro](android/app/proguard-rules.pro) keeps `com.lynx.**` whole; without that the release crashes at start.

```sh
SUPERAPP_REGISTRY_URL=https://registry.example.com/api/miniapps npm run apk:release
# builds the shell for that registry, then android/dist/app-release.apk
```

Since a release build refuses plain HTTP, it needs a registry and bundle servers on HTTPS with a certificate the phone trusts.

**Staging build.** To try a release build against the dev servers, `npm run apk:staging` builds `app-staging.apk`: the release build (R8, no debugging, HTTPS only) with its own app id (`com.superapp.demo.staging`), signed with the debug key, and trusting a dev certificate authority that `npm run tls` creates in `registry/.keys/tls/`. `npm run https` then serves the registry on :8443 and the bundles on :4104-4111 over HTTPS, in front of `npm run services`.

```sh
npm run services     # terminal 1
npm run https        # terminal 2
npm run apk:staging  # creates the dev CA, builds the shell for https://<this computer>:8443
adb install -r android/dist/app-staging.apk
```

Never ship the staging build: it trusts the dev CA, whose private key sits on this computer.

### Trying a local change to the framework

With the framework repository cloned next to this one:

```sh
npm install ../lynx-superapp --install-links   # a copy of the local checkout
npm install lynx-superapp@^0.5.0               # back to the published version
```

## What has been verified

On the Android emulator (Android 14, x86_64) with the APK built here: the home screen, both games with the on-screen controller, live scores, high-score toasts, the stats page, the SQL leaderboard, data surviving an app restart, and updating a mini-app without rebuilding the APK. For offline use: losing the connection with the app open, restarting in airplane mode, opening cached and never-opened mini-apps offline, reconnecting (automatic retry and an updated mini-app), and the server going down while the phone stays online. It has not been run on a physical phone or on iOS, and the query times in the screenshots are laptop speeds.

Also on the emulator: preloading on a fresh install (Snake opened offline without ever being opened online); the database encrypted with a Keystore key created on first use, read back after a restart, and an older unencrypted database converted with its scores intact; the signed list is accepted, a list tampered with after signing is refused, a bundle with a wrong digest fails alone, and hardware Back closes a page and then the app. In 0.5: mini-app storage and the saved list encrypted (older plain values converted), damaged stored data cleared with the notice shown, the release build with R8 starting and refusing plain HTTP (signed with a throwaway keystore), and the staging build loading the signed list and the bundles over HTTPS and running Snake.

Not reproduced on a device: a Keystore key actually invalidated by Android (the recovery path was exercised by damaging the stored data instead), and eviction of pinned bundles from a full cache (covered by the unit tests only).

Everything here is demo-grade: the signed-in user is hard-coded, the registry server has no authentication, and debug builds allow plain HTTP to the dev servers.

### Known dependency findings

`npm audit` reports these. None can be fixed from here yet; all are in build or dev tooling, not in the app.

| Package | Severity | Comes from | Why it is accepted for now |
|---|---|---|---|
| `css-what` < 8.1.0 | moderate | `@modern-js/builder` → svgo 3 (the registry's build) | Build time only, on the registry's own CSS. The Lynx builds (shell and mini-apps) use svgo 4, which `package.json` moves to the fixed 8.1.0 with an override. svgo 3 asks for css-what 6 and loads it as CommonJS, so it is left alone. |
| `react-router` 7.18.4 | high | `@modern-js/runtime-utils`, which pins that exact version | Used by the registry's dev server only. Overriding it leaves Modern.js with a mismatched copy; wait for Modern.js to update. |
| `tar` ≤ 8.0.1 | high | `@vercel/nft` → `@mapbox/node-pre-gyp` (Modern.js deploy tooling) | Build time only; it unpacks no untrusted archives here. |
| `glob`, `minimatch` | moderate | `@vercel/nft` | Build time only, on the project's own files. |
