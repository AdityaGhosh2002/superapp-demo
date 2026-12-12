import './devtools.js';
import { root } from '@lynx-js/react';
import {
  CachedRegistryClient,
  NativeBackButton,
  NativeBundlePreloader,
  NativeNetworkStatus,
  NativeStorage,
  SuperAppProvider,
  buildRegistryUrl,
} from 'lynx-superapp/host';

import { App } from './App.js';
import { recordHostCalls } from './callLog.js';
import { renderError, renderLoading } from './miniAppUi.js';
import { AppRegistryClient } from './registryClient.js';
import { ServerStorage } from './serverStorage.js';
import { createSharedDatabase } from './sharedDatabase.js';

// A stand-in for a real sign-in. Mini-apps with the `user` permission can read it.
const DEMO_USER = { id: 'demo', name: 'Demo User' };

const registryUrl = buildRegistryUrl();
if (!registryUrl) {
  throw new Error('Build the shell with defineShellConfig, which sets the registry URL.');
}
// Where the app has no storage of its own (Lynx Explorer), the registry
// server keeps mini-app data and the database instead.
const storageUrl = registryUrl.replace(/\/api\/miniapps$/, '/api/storage');
const databaseUrl = registryUrl.replace(/\/api\/miniapps$/, '/api/database');

// Offline support. In the Android app these use its native modules: data
// stays on the phone, the last mini-app list is saved there, and the app
// reports when the connection comes and goes. Mini-app bundles are kept on
// the phone by the app itself. Elsewhere they fall back as noted.
const storage = new NativeStorage({ fallback: new ServerStorage(storageUrl) });
const registry = new CachedRegistryClient(
  new AppRegistryClient(registryUrl), // signed and checked in the Android app
  new NativeStorage(), // falls back to memory: the list then lasts one session
);
const network = new NativeNetworkStatus();
// In the Android app, Back closes the open mini-app page before the app.
const backButton = new NativeBackButton();
// Mini-apps marked `preload` in the registry are fetched as soon as the list
// arrives (on the first launch after install, the first list), so they open
// offline before anyone has opened them. Does nothing in Lynx Explorer.
const preloader = new NativeBundlePreloader();

// Everything the shell customises is passed in here; the framework is not edited.
root.render(
  <SuperAppProvider
    registry={registry}
    user={DEMO_USER}
    storage={storage}
    network={network}
    backButton={backButton}
    preloader={preloader}
    sql={() => createSharedDatabase(databaseUrl)}
    decorators={[recordHostCalls]}
    renderLoading={renderLoading}
    renderError={renderError}
  >
    <App />
  </SuperAppProvider>,
);

if (import.meta.webpackHot) {
  import.meta.webpackHot.accept();
}
