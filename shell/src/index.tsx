import '@lynx-js/preact-devtools';
import '@lynx-js/react/debug';
import { root } from '@lynx-js/react';
import {
  CachedRegistryClient,
  HttpRegistryClient,
  NativeNetworkStatus,
  NativeStorage,
  SuperAppProvider,
  buildRegistryUrl,
} from 'lynx-superapp/host';

import { App } from './App.js';
import { recordHostCalls } from './callLog.js';
import { renderError, renderLoading } from './miniAppUi.js';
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
  new HttpRegistryClient(registryUrl),
  new NativeStorage(), // falls back to memory: the list then lasts one session
);
const network = new NativeNetworkStatus();

// Everything the shell customises is passed in here; the framework is not edited.
root.render(
  <SuperAppProvider
    registry={registry}
    user={DEMO_USER}
    storage={storage}
    network={network}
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
