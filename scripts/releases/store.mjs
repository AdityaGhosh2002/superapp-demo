// The demo's release store: what a deployment control plane would own.
//
//   registry/.releases/artifacts/<id>/<version>-<digest>.lynx.bundle
//       Every published bundle, written once and never changed, so any
//       release can be served again for a rollback.
//   registry/.releases/channels/<channel>.json
//       Per channel: which release of each mini-app is current, the ones
//       before it, its status, a sequence that only goes up, and an audit log.
//   registry/.releases/chaos.json
//       Faults for the deploy tests: registry or bundle server down, a
//       corrupted bundle, an oversized or slow registry answer.
//
// The registry (api/lambda/miniapps.ts) reads the channel files; the
// artifact server (scripts/artifacts-server.mjs) serves the bundles.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const RELEASES = path.join(ROOT, 'registry', '.releases');
export const ARTIFACTS = path.join(RELEASES, 'artifacts');
export const CHANNELS = path.join(RELEASES, 'channels');
export const CHAOS = path.join(RELEASES, 'chaos.json');
export const CHANNEL_NAME = /^[a-z0-9][a-z0-9-]{0,31}$/;
export const STATUSES = ['active', 'deprecated', 'disabled', 'revoked'];

/** `sha256-<base64>`, the manifest's integrity format. */
export function integrityOf(bytes) {
  return `sha256-${createHash('sha256').update(bytes).digest('base64')}`;
}

function writeAtomically(file, text) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, text);
  renameSync(temp, file);
}

export function channelFile(channel) {
  if (!CHANNEL_NAME.test(channel)) {
    throw new Error(`Not a channel name: ${channel}`);
  }
  return path.join(CHANNELS, `${channel}.json`);
}

/** A channel's state; an empty one if it was never published to. */
export function readChannel(channel) {
  const file = channelFile(channel);
  if (!existsSync(file)) {
    return { channel, sequence: 0, apps: {}, audit: [] };
  }
  return JSON.parse(readFileSync(file, 'utf8'));
}

/**
 * Saves a change as the next sequence. Sequences are times in milliseconds,
 * always above the last one, so a device never sees a change as older than
 * a list it already accepted, whichever channel it was on before.
 */
export function writeChannel(state, action) {
  const sequence = Math.max(Date.now(), state.sequence + 1);
  const next = {
    ...state,
    sequence,
    audit: [...state.audit, { sequence, time: new Date().toISOString(), ...action }].slice(-200),
  };
  writeAtomically(channelFile(state.channel), `${JSON.stringify(next, null, 2)}\n`);
  return next;
}

/** Copies a bundle into the store. The same version with other bytes is refused: versions are immutable. */
export function storeArtifact(id, version, bytes) {
  const integrity = integrityOf(bytes);
  const hex = createHash('sha256').update(bytes).digest('hex');
  const file = `${version}-${hex.slice(0, 12)}.lynx.bundle`;
  const folder = path.join(ARTIFACTS, id);
  mkdirSync(folder, { recursive: true });
  const target = path.join(folder, file);
  if (!existsSync(target)) {
    writeAtomically(target, bytes);
  }
  return { version, file, integrity };
}

export function readChaos() {
  try {
    return JSON.parse(readFileSync(CHAOS, 'utf8'));
  } catch {
    return {};
  }
}

export function writeChaos(chaos) {
  writeAtomically(CHAOS, `${JSON.stringify(chaos, null, 2)}\n`);
}

/** The release that is current for a mini-app on a channel, and the ones before it, newest first. */
export function currentAndBefore(app) {
  const index = app.history.findIndex((release) => release.version === app.current);
  if (index === -1) {
    return { current: undefined, before: [] };
  }
  return { current: app.history[index], before: app.history.slice(0, index).reverse() };
}
