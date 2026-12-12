import {
  HttpRegistryClient,
  NativeSignatureVerifier,
  NativeStorage,
  SignedRegistryClient,
} from 'lynx-superapp/host';
import type { RegistryClient } from 'lynx-superapp/host';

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
  private inner?: RegistryClient;

  constructor(url: string) {
    this.source = url;
  }

  load() {
    this.inner ??= NativeSignatureVerifier.available()
      ? new SignedRegistryClient(this.source, new NativeSignatureVerifier(), {
          // Remembers the newest list seen, so an older one is refused after a restart.
          storage: new NativeStorage(),
        })
      : new HttpRegistryClient(this.source);
    return this.inner.load();
  }
}
