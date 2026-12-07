import '@lynx-js/preact-devtools';
import '@lynx-js/react/debug';
import { root } from '@lynx-js/react';
import { SuperAppProvider, buildRegistryUrl } from '@superapp/framework/host';

import { App } from './App.js';
import { recordHostCalls } from './callLog.js';
import { renderError, renderLoading } from './miniAppUi.js';
import { ServerStorage } from './serverStorage.js';
import { createSharedDatabase } from './sharedDatabase.js';

// A stand-in for a real sign-in. Mini-apps with the `user` permission can read it.
const DEMO_USER = { id: 'demo', name: 'Demo User' };

// The registry server also stores mini-app data, next to its mini-app list.
const storageUrl = buildRegistryUrl()?.replace(/\/api\/miniapps$/, '/api/storage');
// It also keeps the latest copy of the shared SQL database, which runs in the app.
const databaseUrl = buildRegistryUrl()?.replace(/\/api\/miniapps$/, '/api/database');

// Everything the shell customises is passed in here; the framework is not edited.
root.render(
  <SuperAppProvider
    user={DEMO_USER}
    storage={storageUrl ? new ServerStorage(storageUrl) : undefined}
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
