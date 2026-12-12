# Working offline

In the Android app, the arcade keeps working without a connection, using what the phone saw last. When the connection comes back, it updates by itself.

<p align="center">
  <img src="media/offline-demo.gif" width="300" alt="Recording: the arcade going offline and coming back online">
</p>

The GIF plays at 1.5× speed. The [full-speed MP4 (220 KB)](media/offline-demo.mp4) is also available. It was recorded on the Android 14 emulator, before preloading was added. Snake is now preloaded, so the *not available offline* step at 0:42 no longer happens for it. See [step 2](#2-bundles-are-kept-on-the-phone).

## What the recording shows

| Time in the MP4 | What happens |
|---|---|
| 0:02 | The app starts online with fresh data. The shell fetches the mini-app list from the registry and saves a copy on the phone. |
| 0:10 | Play Dodge. The arcade page, the score bar, the controller and the game are each downloaded once and kept on the phone. |
| 0:22 | Back to home, then airplane mode goes on. |
| 0:32 | The app is closed and started again **with no connection**. The banner reads *You are offline. Showing mini-apps as of 16:36*. The list, the mini-apps and the scores all come from the phone. |
| 0:42 | Open Snake. It was never opened while online, so its bundle is not on the phone. The arcade page, the score bar and the controller around it still load; only Snake shows *Snake is not available offline*, with a Try again button. |
| 0:47 | Airplane mode goes off. Nobody touches the phone: about a second later Snake loads on its own and is playable. |
| 1:02 | Back to home: online again, the banner is gone. |

## How it works

Four things must survive without a network: the mini-app list, the mini-app bundles, the user's data, and knowing whether the phone is online. The [lynx-superapp](https://www.npmjs.com/package/lynx-superapp) framework handles the list and the reconnect logic. The Android app supplies storage, connectivity and a bundle fetcher that keeps a copy of every bundle it downloads.

```mermaid
flowchart LR
  subgraph phone[Android app]
    BS[BundleSource<br/>keeps every bundle]
    ST[SuperAppStorage<br/>native module]
    NW[SuperAppNetwork<br/>native module + event]
  end
  subgraph shell[Shell, using lynx-superapp]
    RS[RegistrySync]
    CR[CachedRegistryClient]
    MV[MiniAppView]
    DB[Shared database]
  end
  REG[(Registry)]
  CR -- GET /api/miniapps --> REG
  CR -- saved list --> ST
  DB -- snapshot --> ST
  NW -- online / offline --> RS
  RS --> CR
  RS -- generation + 1 --> MV
  MV -- bundle?v=version --> BS
```

### 1. The mini-app list is saved after every fetch

[index.tsx](../shell/src/index.tsx) wraps the HTTP registry client in `CachedRegistryClient`:

```tsx
const registry = new CachedRegistryClient(new AppRegistryClient(registryUrl), new NativeStorage());
```

`AppRegistryClient` ([registryClient.ts](../shell/src/registryClient.ts)) fetches the signed list and checks it. Each successful fetch saves `{miniapps, fetchedAt}` on the phone; only a list that passed the checks is saved, and the saved copy is checked again when it is read. If a fetch fails and a saved copy exists, the shell uses the saved copy and records that it came from the cache. That record is where the banner's time comes from. If nothing was ever saved, the error is shown as before.

### 2. Bundles are kept on the phone

[BundleSource.java](../android/app/src/main/java/com/superapp/demo/BundleSource.java) fetches every bundle from the network first, with a 3-second connect timeout. It writes each bundle to `files/bundles/<sha256 of the URL>`. When the network fails, it serves the kept copy. If there is no kept copy, it reports an error, which the shell turns into the *not available offline* message. Kept copies are checked against the digest in the signed list just like fresh downloads. If the server answers 401, 403, 404 or 410, the kept copy is forgotten instead of used.

A mini-app works offline once it has been opened while online, or once it has been **preloaded**. Registry entries with `preload: true` (the arcade page and its games) are downloaded in the background as soon as the app gets the mini-app list from the registry, so on a fresh install they work offline from the first launch with a connection. Preloads run one at a time, skip bundles already kept, and go through the same digest checks.

### 3. Data stays on the phone

The scores and the shared SQL database are saved with `SuperAppStorage`. Both are encrypted first, with AES keys kept in the Android Keystore (one for the database, one for storage), created the first time they are needed and reused after. The saved mini-app list is encrypted the same way. If a key is ever lost, the shell clears what it can no longer read and says so. That native module writes one file per key under `files/superapp-storage`, using a temporary file and a rename, so a crash cannot leave a half-written file. In the browser, where the module does not exist, the same code falls back to the demo server.

### 4. The shell knows when it is offline

[MainActivity.java](../android/app/src/main/java/com/superapp/demo/MainActivity.java) listens to Android's connectivity callbacks. On each change it sends the global event `superapp:network` with `{online}` to the Lynx page. The framework's `NativeNetworkStatus` reads the current state from the `SuperAppNetwork` module and then follows the event.

The shell also counts as offline when Android reports a connection but the registry cannot be reached, for example when the server is down. Either way the banner shows.

### 5. Coming back online

`RegistrySync` in the framework retries 15 seconds after a failure, then backs off, doubling the wait up to two minutes. It also retries at once when the network reports that the phone is online again. When a fetch succeeds after a failure:

- the fresh list replaces the saved one, and the banner goes;
- the framework increments a `generation` counter, so any mini-app that failed (Snake in the recording) tries to load again without a tap;
- each bundle URL carries the mini-app's version (`?v=0.1.0`). A mini-app whose version was bumped while the phone was offline gets a new URL, so the new bundle is downloaded instead of the kept copy being reused.

```mermaid
sequenceDiagram
  participant N as Android
  participant S as Shell (RegistrySync)
  participant R as Registry
  participant V as Snake

  Note over N,V: Offline
  S->>R: GET /api/miniapps
  R--xS: fails
  S->>S: use saved list, show banner
  V--xV: no kept bundle: "not available offline"
  Note over N,V: Connection back
  N->>S: superapp:network {online: true}
  S->>R: GET /api/miniapps (at once)
  R-->>S: fresh list
  S->>S: banner off, generation + 1
  S->>V: retry
  V-->>V: bundle fetched and kept
```

## Who does what

| Part | Responsibility |
|---|---|
| `lynx-superapp` | saves the list (`CachedRegistryClient`), tracks online state and retries (`RegistrySync`, `NativeNetworkStatus`), retries failed mini-apps, versioned bundle URLs, device storage adapter (`NativeStorage`, `StorageSnapshots`), preloading (`Preloading`, `NativeBundlePreloader`), encryption (`EncryptedSnapshots`, `EncryptedStorage`, `NativeCipher`) |
| Shell ([index.tsx](../shell/src/index.tsx), [App.tsx](../shell/src/App.tsx), [miniAppUi.tsx](../shell/src/miniAppUi.tsx)) | wires up those pieces, shows the offline banner and the *not available offline* message |
| Android app ([android/](../android/app/src/main/java/com/superapp/demo)) | the `SuperAppStorage`, `SuperAppNetwork`, `SuperAppBundles` and `SuperAppCrypto` modules, the `superapp:network` event, the bundle fetcher that keeps and preloads copies |

The framework's side, with the native contract any host app must implement, is described in [lynx-superapp's README](https://github.com/AdityaGhosh2002/lynx-superapp#working-offline).

## Try it yourself

The app needs Android 8.0 (API 26) or later. Start the servers and install the app as described in [Running it](../README.md#running-it), then:

```sh
adb shell cmd connectivity airplane-mode enable    # go offline
adb shell am force-stop com.superapp.demo          # restart the app with no connection
adb shell am start -n com.superapp.demo/.MainActivity
adb shell cmd connectivity airplane-mode disable   # come back online
```

To watch the update arrive, bump a mini-app's `version` in [registry/shared/registry.ts](../registry/shared/registry.ts) and rebuild that mini-app while the phone is offline. It is replaced as soon as the phone reconnects.

## Limits

- Only mini-apps opened or preloaded while online are available offline. A first launch with no connection has nothing to preload.
- Preloaded copies share the bundle cache's limits (100 MB, 64 files). They are kept before any other copy, so they go only if preloaded bundles alone exceed the limits.
- Changes made offline stay on the phone. Nothing is synced to a server.
- A saved list is used however old it is. The framework can refuse old copies (`maxAge`), but the demo does not set it, so a mini-app removed from the registry stays usable offline until the phone reconnects.
- Offline support is in the Android app only. The browser version has no device storage or bundle copies.
