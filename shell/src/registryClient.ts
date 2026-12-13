import {
  HttpRegistryClient,
  NativeSignatureVerifier,
  SignedRegistryClient,
} from 'lynx-superapp/host';
import type { RegistryClient, StorageAdapter } from 'lynx-superapp/host';

/**
 * Where the mini-app list comes from, chosen on first use (native modules
 * exist only then):
 *
 * - In the Android app, which can verify signatures natively: only a list
 *   signed by the registry's key is accepted, and every bundle must match
 *   the digest the list gives for it.
 * - Elsewhere (Lynx Explorer, which has no verifier module): the plain list.
 */
export class AppRegistryClient implements RegistryClient {
  readonly source: string;
  private readonly storage: StorageAdapter;
  private inner?: RegistryClient;

  /** `storage` keeps the newest list's sequence number between launches. */
  constructor(url: string, storage: StorageAdapter) {
    this.source = url;
    this.storage = storage;
  }

  load() {
    return this.client().load();
  }

  // What CachedRegistryClient asks: the rules and signing of the client chosen.
  get policy() {
    return this.client().policy;
  }

  get signed() {
    return this.client().signed;
  }

  get lastSequence() {
    return this.client().lastSequence;
  }

  private client(): RegistryClient {
    this.inner ??= NativeSignatureVerifier.available()
      ? new SignedRegistryClient(this.source, new NativeSignatureVerifier(), {
          // Remembers the newest list seen, so an older one is refused after a restart.
          storage: this.storage,
        })
      : new HttpRegistryClient(this.source);
    return this.inner;
  }
}
