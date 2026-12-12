import type { SqlEngine } from 'lynx-superapp/host';
import { NativeCipher, NativeStorage } from 'lynx-superapp/host';
import {
  EncryptedSnapshots,
  SqliteEngine,
  StorageSnapshots,
  base64ToBytes,
  bytesToBase64,
} from 'lynx-superapp/sqlite';
import type { SnapshotStore } from 'lynx-superapp/sqlite';

import { reportDataReset } from './dataResets.js';

/**
 * Keeps the latest copy of the database on the registry server. The server
 * only stores the file: every query runs in the app.
 */
class ServerSnapshots implements SnapshotStore {
  private readonly endpoint: string;

  constructor(endpoint: string) {
    this.endpoint = endpoint;
  }

  async load(): Promise<Uint8Array | null> {
    const response = await fetch(this.endpoint);
    if (!response.ok) {
      throw new Error(`could not load the database: status ${response.status}`);
    }
    const { snapshot } = (await response.json()) as { snapshot: string | null };
    return snapshot ? base64ToBytes(snapshot) : null;
  }

  async save(database: Uint8Array): Promise<void> {
    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ snapshot: bytesToBase64(database) }),
    });
    const result = response.ok
      ? ((await response.json()) as { ok: boolean; error?: string })
      : { ok: false, error: `status ${response.status}` };
    if (!result.ok) {
      throw new Error(result.error ?? 'the server refused the database');
    }
  }
}

/**
 * The engine behind `host.sql`: SQLite running inside the app. Passed to
 * `SuperAppProvider` as `sql`, which calls it the first time a mini-app runs
 * SQL.
 *
 * The database file is kept on the device when the app can store files (the
 * Android app), so it works offline. There it is encrypted with an AES key in
 * the Android Keystore: the app creates the key the first time the database
 * is saved and reuses it after, and the key never reaches JavaScript. A
 * database saved unencrypted by an older build is encrypted on first load.
 *
 * Otherwise (Lynx Explorer) its latest copy is kept on the registry server,
 * or only in memory without an endpoint.
 */
export function createSharedDatabase(endpoint: string | undefined): SqlEngine {
  // SQLite is only needed where mini-app code runs, not on the thread that draws.
  'background only';
  const snapshots = NativeStorage.available()
    ? // Fails loudly rather than store plain data if the crypto module is missing.
      new EncryptedSnapshots(
        new StorageSnapshots(new NativeStorage()),
        new NativeCipher({ keyAlias: 'superapp-database' }),
        {
          // A database this device can no longer decrypt is replaced by an
          // empty one, and the user is told; otherwise SQL would stay broken.
          unreadable: 'reset',
          onReset: () => reportDataReset('the shared database'),
        },
      )
    : endpoint
      ? new ServerSnapshots(endpoint)
      : undefined;
  return new SqliteEngine({ snapshots });
}
