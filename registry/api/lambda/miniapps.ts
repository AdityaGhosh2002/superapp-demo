import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { createPrivateKey } from 'node:crypto';
import type { KeyObject } from 'node:crypto';

import { useHonoContext } from '@modern-js/server-runtime';
import type { MiniAppManifest, RegistryResponse } from 'lynx-superapp';
import { bundleIntegrity, resolveRegistry, signRegistry } from 'lynx-superapp/registry';
import { MINIAPPS } from '../../shared/registry';

const KEY_ID = 'demo-1';
const KEY_FILE = path.join(process.cwd(), '.keys', `${KEY_ID}.private.pem`);
const MINIAPPS_DIR = path.join(process.cwd(), '..', 'miniapps');
/** How long a signed list stays valid; the app refuses it after that. */
const TTL = 24 * 60 * 60 * 1000;

let key: KeyObject | null | undefined;

/** The signing key, once; null if `node scripts/keys.mjs` has not been run. */
async function signingKey(): Promise<KeyObject | null> {
  if (key === undefined) {
    try {
      key = createPrivateKey(await readFile(KEY_FILE, 'utf8'));
    } catch {
      key = null;
      console.warn(`[registry] no signing key at ${KEY_FILE}: answering unsigned.`);
    }
  }
  return key;
}

const digests = new Map<string, { mtime: number; integrity: string }>();

/** The digest of a mini-app's built bundle, recomputed when the file changes. */
async function integrityOf(id: string, bundle = 'main.lynx.bundle'): Promise<string | undefined> {
  const file = path.join(MINIAPPS_DIR, id, 'dist', bundle);
  try {
    const { mtimeMs } = await stat(file);
    const cached = digests.get(file);
    if (cached?.mtime === mtimeMs) {
      return cached.integrity;
    }
    const integrity = bundleIntegrity(await readFile(file));
    digests.set(file, { mtime: mtimeMs, integrity });
    return integrity;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error(`[registry] could not hash ${file}:`, error);
    }
    return undefined; // Not built: a signed list then leaves it out (see below).
  }
}

/**
 * GET /api/miniapps — the list of mini-apps the shell can load.
 *
 * With a signing key: a signed envelope (`SignedRegistryClient`), each
 * mini-app carrying the digest of its bundle, so the app can check both the
 * list and every bundle. A mini-app that is not built has no digest and is
 * left out, since the app would refuse it anyway.
 * Without one: the plain list, which only unsigned shells accept.
 *
 * Asked over HTTPS through the development proxy, bundle URLs are HTTPS too.
 */
export const get = async (): Promise<RegistryResponse | ReturnType<typeof signRegistry>> => {
  const c = useHonoContext();
  const hostname = new URL(c.req.url).hostname;
  // Reached through scripts/https-proxy.mjs: list the mini-apps at their HTTPS
  // ports too (3104 -> 4104), so a release-like build never needs plain HTTP.
  const overHttps = c.req.header('x-forwarded-proto') === 'https';
  const plain = resolveRegistry(
    MINIAPPS,
    hostname,
    overHttps ? { origin: (port) => `https://${hostname}:${port + 1000}` } : {},
  );
  const privateKey = await signingKey();
  if (!privateKey) {
    return plain;
  }
  const withDigests: MiniAppManifest[] = [];
  for (const app of plain.miniapps) {
    const entry = MINIAPPS.find((candidate) => candidate.id === app.id);
    const integrity = await integrityOf(app.id, entry?.bundle);
    if (integrity) {
      withDigests.push({ ...app, integrity });
    }
  }
  return signRegistry({ miniapps: withDigests }, { privateKey, keyId: KEY_ID, ttl: TTL });
};
