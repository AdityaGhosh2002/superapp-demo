import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { createPrivateKey } from 'node:crypto';
import type { KeyObject } from 'node:crypto';

import { useHonoContext } from '@modern-js/server-runtime';
import type { MiniAppManifest, MiniAppRelease, RegistryResponse } from 'lynx-superapp';
import { bundleIntegrity, resolveRegistry, signRegistry } from 'lynx-superapp/registry';
import { MINIAPPS } from '../../shared/registry';

const KEY_ID = 'demo-1';
const KEY_FILE = path.join(process.cwd(), '.keys', `${KEY_ID}.private.pem`);
const MINIAPPS_DIR = path.join(process.cwd(), '..', 'miniapps');
const RELEASES = path.join(process.cwd(), '.releases');
/** How long a signed list stays valid; the app refuses it after that. */
const TTL = 24 * 60 * 60 * 1000;
/** Earlier releases listed as fallbacks, for older shells and for going back. */
const FALLBACKS = 3;
const CHANNEL = /^[a-z0-9][a-z0-9-]{0,31}$/;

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

interface StoredRelease extends MiniAppRelease {
  file: string;
}

interface ChannelState {
  channel: string;
  sequence: number;
  apps: Record<string, { status: MiniAppManifest['status']; current: string; history: StoredRelease[] }>;
}

interface Chaos {
  registryDown?: boolean;
  oversize?: boolean;
  slowMs?: number;
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

/**
 * A channel's list, from the release store (scripts/releases): each
 * mini-app's current release, served by the artifact server, with up to
 * three earlier ones as fallbacks, and its status. Only published mini-apps
 * are listed.
 */
function channelList(state: ChannelState, artifactOrigin: string): MiniAppManifest[] {
  const list: MiniAppManifest[] = [];
  for (const entry of MINIAPPS) {
    const app = state.apps[entry.id];
    if (!app) {
      continue;
    }
    const index = app.history.findIndex((release) => release.version === app.current);
    if (index === -1) {
      continue;
    }
    const toRelease = ({ file, version, integrity, minShellVersion, hostApi }: StoredRelease) => ({
      version,
      url: `${artifactOrigin}/${entry.id}/${file}`,
      integrity,
      ...(minShellVersion ? { minShellVersion } : {}),
      ...(hostApi ? { hostApi } : {}),
    });
    const { port: _port, bundle: _bundle, ...metadata } = entry;
    const fallbacks = app.history.slice(0, index).reverse().slice(0, FALLBACKS).map(toRelease);
    list.push({
      ...metadata,
      ...toRelease(app.history[index]!),
      channel: state.channel,
      status: app.status ?? 'active',
      ...(fallbacks.length > 0 ? { fallbacks } : {}),
    });
  }
  return list;
}

/**
 * GET /api/miniapps[?channel=staging] — the list of mini-apps the shell can load.
 *
 * Without a channel (development): every mini-app as built right now,
 * served by its own dev server, signed with the time as its sequence.
 * With a channel: what `npm run release` published there (see
 * scripts/releases/cli.mjs), signed with the channel's sequence, so a
 * rollback is a new, higher sequence rather than an old list replayed.
 *
 * With a signing key: a signed envelope (`SignedRegistryClient`), each
 * mini-app carrying the digest of its bundle. A mini-app that is not built
 * has no digest and is left out, since the app would refuse it anyway.
 * Without one: the plain list, which only unsigned shells accept.
 *
 * Asked over HTTPS through the development proxy, bundle URLs are HTTPS too.
 */
export const get = async (): Promise<
  RegistryResponse | (ReturnType<typeof signRegistry> & { padding?: string })
> => {
  const c = useHonoContext();
  const hostname = new URL(c.req.url).hostname;
  // Reached through scripts/https-proxy.mjs: list the mini-apps at their HTTPS
  // ports too (3104 -> 4104, artifacts 8090 -> 9090), so a release-like build
  // never needs plain HTTP.
  const overHttps = c.req.header('x-forwarded-proto') === 'https';
  const channel = c.req.query('channel');

  const chaos = await readJson<Chaos>(path.join(RELEASES, 'chaos.json'), {});
  if (channel && chaos.registryDown) {
    throw new Error('Registry down (chaos).');
  }
  if (channel && chaos.slowMs) {
    await new Promise((resolve) => setTimeout(resolve, chaos.slowMs));
  }

  let miniapps: MiniAppManifest[];
  let sequence: number | undefined;
  if (channel) {
    if (!CHANNEL.test(channel) || !existsSync(path.join(RELEASES, 'channels', `${channel}.json`))) {
      throw new Error(`No channel named ${channel}.`);
    }
    const state = await readJson<ChannelState>(path.join(RELEASES, 'channels', `${channel}.json`), {
      channel,
      sequence: 0,
      apps: {},
    });
    miniapps = channelList(state, overHttps ? `https://${hostname}:9090` : `http://${hostname}:8090`);
    sequence = state.sequence;
  } else {
    const plain = resolveRegistry(
      MINIAPPS,
      hostname,
      overHttps ? { origin: (port) => `https://${hostname}:${port + 1000}` } : {},
    );
    miniapps = [];
    for (const app of plain.miniapps) {
      const entry = MINIAPPS.find((candidate) => candidate.id === app.id);
      const integrity = await integrityOf(app.id, entry?.bundle);
      // Unsigned answers list everything; signed ones only what has a digest.
      miniapps.push(integrity ? { ...app, integrity } : app);
    }
  }

  const privateKey = await signingKey();
  if (!privateKey) {
    return { miniapps };
  }
  const signed = signRegistry(
    { miniapps: miniapps.filter((app) => app.integrity) },
    { privateKey, keyId: KEY_ID, ttl: TTL, sequence },
  );
  // For the deploy tests: an answer over the shell's 1 MB limit.
  return channel && chaos.oversize ? { ...signed, padding: ' '.repeat(2 * 1024 * 1024) } : signed;
};
