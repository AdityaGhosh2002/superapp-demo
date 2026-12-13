import './devtools.js';
import { root } from '@lynx-js/react';
import {
  CachedRegistryClient,
  EncryptedStorage,
  NativeBackButton,
  NativeBundleEvents,
  NativeBundlePreloader,
  NativeCipher,
  NativeNetworkStatus,
  NativeStorage,
  SuperAppProvider,
  buildRegistryUrl,
} from 'lynx-superapp/host';

import { App } from './App.js';
import { recordHostCalls } from './callLog.js';
import { reportDataReset } from './dataResets.js';
import { renderError, renderLoading, renderUnavailable } from './miniAppUi.js';
import { AppRegistryClient } from './registryClient.js';
import { ServerStorage } from './serverStorage.js';
import { createSharedDatabase } from './sharedDatabase.js';
import { telemetry } from './telemetry.js';

// A stand-in for a real sign-in. Mini-apps with the `user` permission can read it.
const DEMO_USER = { id: 'demo', name: 'Demo User' };

const registryUrl = buildRegistryUrl();
if (!registryUrl) {
  throw new Error('Build the shell with defineShellConfig, which sets the registry URL.');
}
// Where the app has no storage of its own (Lynx Explorer), the registry
// server keeps mini-app data and the database instead.
// The registry URL may name a channel (?channel=staging); these do not.
const storageUrl = registryUrl.replace(/\/api\/miniapps(\?.*)?$/, '/api/storage');
const databaseUrl = registryUrl.replace(/\/api\/miniapps(\?.*)?$/, '/api/database');

// Offline support. In the Android app these use its native modules: data
// stays on the phone, the last mini-app list is saved there, and the app
// reports when the connection comes and goes. Mini-app bundles are kept on
// the phone by the app itself. Elsewhere they fall back as noted.
//
// On the device, every saved value is encrypted with an AES key kept in the
// Android Keystore (created on first use, reused after). Data that cannot be
// decrypted any more is cleared and the user is told, rather than leaving
// the app stuck. In Lynx Explorer, where data is not on the device, values
// pass through as they are.
const storageCipher = new NativeCipher({ keyAlias: 'superapp-storage' });
const encrypted = (inner: NativeStorage, what: string) =>
  new EncryptedStorage(inner, storageCipher, {
    when: () => NativeStorage.available(),
    unreadable: 'reset',
    onReset: () => reportDataReset(what),
  });
const storage = encrypted(
  new NativeStorage({ fallback: new ServerStorage(storageUrl) }),
  'mini-app data',
);
// Falls back to memory: the list then lasts one session.
const registryStorage = encrypted(new NativeStorage(), 'the saved mini-app list');
const registry = new CachedRegistryClient(
  new AppRegistryClient(registryUrl, registryStorage), // signed and checked in the Android app
  registryStorage,
);
const network = new NativeNetworkStatus();
// In the Android app, Back closes the open mini-app page before the app.
const backButton = new NativeBackButton();
// Mini-apps marked `preload` in the registry are fetched as soon as the list
// arrives (on the first launch after install, the first list), so they open
// offline before anyone has opened them. Does nothing in Lynx Explorer.
const preloader = new NativeBundlePreloader();
// How the app fetched each bundle (network, kept copy), for telemetry.
const bundleEvents = new NativeBundleEvents();

// Everything the shell customises is passed in here; the framework is not edited.
root.render(
  <SuperAppProvider
    registry={registry}
    user={DEMO_USER}
    storage={storage}
    network={network}
    backButton={backButton}
    preloader={preloader}
    bundleEvents={bundleEvents}
    telemetry={telemetry}
    sql={() => createSharedDatabase(databaseUrl)}
    decorators={[recordHostCalls]}
    renderLoading={renderLoading}
    renderError={renderError}
    renderUnavailable={renderUnavailable}
  >
    <App />
  </SuperAppProvider>,
);

if (import.meta.webpackHot) {
  import.meta.webpackHot.accept();
}
