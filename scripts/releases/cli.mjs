// npm run release -- <command> ...   (the demo's deployment control plane)
//
//   publish <id|--all> [--channel c] [--version x.y.z] [--min-shell x.y.z] [--host-api m.n]
//       Stores the built bundle (miniapps/<id>/dist) and makes it current.
//   promote <id|--all> --from staging --to production
//       Makes the same artifact current on another channel. Nothing is rebuilt.
//   rollback <id> [--channel c] [--to x.y.z]
//       Makes the previous release (or --to) current again, as a new change
//       with a higher sequence: an old signed list is never replayed.
//   disable | enable | revoke | deprecate <id> [--channel c]
//   status [--channel c]
//   chaos [registry-down|cdn-down|oversize|slow|corrupt=<id>|clear] ...
//       Faults for the deploy tests (scripts/e2e/android.mjs).
//
// The channel defaults to `staging`. Every change is logged in the
// channel's audit list with who ran it.
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  ROOT,
  currentAndBefore,
  readChannel,
  readChaos,
  storeArtifact,
  writeChannel,
  writeChaos,
} from './store.mjs';

const VERSION = /^\d+\.\d+\.\d+$/;
const HOST_API = /^\d+\.\d+$/;
const MINIAPPS = ['snake', 'controller', 'highscore', 'dodge', 'arcade', 'dashboard', 'promo', 'leaderboard'];

function parse(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const name = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        flags[name] = true;
      } else {
        flags[name] = next;
        i++;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

const by = () => process.env.CI ? `ci:${process.env.GITHUB_ACTOR ?? 'unknown'}` : `local:${os.userInfo().username}`;

function targets(positional, flags) {
  const ids = flags.all ? MINIAPPS : positional.slice(1);
  if (ids.length === 0) fail('Name a mini-app, or --all.');
  for (const id of ids) {
    if (!MINIAPPS.includes(id)) fail(`No mini-app named ${id}.`);
  }
  return ids;
}

function publish(ids, flags) {
  const channel = flags.channel ?? 'staging';
  let state = readChannel(channel);
  for (const id of ids) {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'miniapps', id, 'package.json'), 'utf8'));
    const version = flags.version ?? pkg.version;
    if (!VERSION.test(version)) fail(`${id}: not an x.y.z version: ${version}`);
    if (flags['min-shell'] && !VERSION.test(flags['min-shell'])) fail('--min-shell needs x.y.z');
    if (flags['host-api'] && !HOST_API.test(flags['host-api'])) fail('--host-api needs major.minor');
    let bytes;
    try {
      bytes = readFileSync(path.join(ROOT, 'miniapps', id, 'dist', 'main.lynx.bundle'));
    } catch {
      fail(`${id} is not built: npm run build -w @superapp/demo-${id}`);
    }
    const app = state.apps[id] ?? { status: 'active', history: [] };
    const existing = app.history.find((release) => release.version === version);
    const stored = storeArtifact(id, version, bytes);
    if (existing && existing.integrity !== stored.integrity) {
      fail(`${id} ${version} was already published with other bytes. Versions are immutable: bump the version.`);
    }
    const release = existing ?? {
      ...stored,
      ...(flags['min-shell'] ? { minShellVersion: flags['min-shell'] } : {}),
      ...(flags['host-api'] ? { hostApi: flags['host-api'] } : {}),
      publishedAt: new Date().toISOString(),
    };
    const history = existing ? app.history : [...app.history, release];
    state = writeChannel(
      { ...state, apps: { ...state.apps, [id]: { ...app, history, current: version } } },
      { action: 'publish', id, version, integrity: release.integrity, by: by() },
    );
    console.log(`${channel}: ${id} ${version} is current (sequence ${state.sequence})`);
  }
}

function promote(ids, flags) {
  const from = readChannel(flags.from ?? fail('--from is needed'));
  let to = readChannel(flags.to ?? fail('--to is needed'));
  for (const id of ids) {
    const source = from.apps[id];
    const { current } = source ? currentAndBefore(source) : {};
    if (!current) fail(`${id} has no current release on ${from.channel}.`);
    const app = to.apps[id] ?? { status: 'active', history: [] };
    const history = app.history.some((release) => release.version === current.version)
      ? app.history
      : [...app.history, current];
    to = writeChannel(
      { ...to, apps: { ...to.apps, [id]: { ...app, history, current: current.version } } },
      { action: 'promote', id, version: current.version, from: from.channel, by: by() },
    );
    console.log(`${to.channel}: ${id} ${current.version} promoted from ${from.channel} (sequence ${to.sequence})`);
  }
}

function rollback(id, flags) {
  const channel = flags.channel ?? 'staging';
  const state = readChannel(channel);
  const app = state.apps[id];
  if (!app) fail(`${id} was never published on ${channel}.`);
  const { current, before } = currentAndBefore(app);
  const target = flags.to
    ? app.history.find((release) => release.version === flags.to)
    : before[0];
  if (!target) fail(flags.to ? `${id} ${flags.to} was never published on ${channel}.` : `${id} has no release before ${current?.version}.`);
  const next = writeChannel(
    { ...state, apps: { ...state.apps, [id]: { ...app, current: target.version } } },
    { action: 'rollback', id, from: current?.version, version: target.version, by: by() },
  );
  console.log(`${channel}: ${id} rolled back ${current?.version} -> ${target.version} (sequence ${next.sequence})`);
}

function setStatus(id, status, flags) {
  const channel = flags.channel ?? 'staging';
  const state = readChannel(channel);
  const app = state.apps[id];
  if (!app) fail(`${id} was never published on ${channel}.`);
  const next = writeChannel(
    { ...state, apps: { ...state.apps, [id]: { ...app, status } } },
    { action: 'status', id, status, by: by() },
  );
  console.log(`${channel}: ${id} is ${status} (sequence ${next.sequence})`);
}

function status(flags) {
  const state = readChannel(flags.channel ?? 'staging');
  console.log(`${state.channel}: sequence ${state.sequence}`);
  for (const [id, app] of Object.entries(state.apps)) {
    const { before } = currentAndBefore(app);
    console.log(`  ${id.padEnd(12)} ${app.current.padEnd(8)} ${app.status.padEnd(10)} before: ${before.map((r) => r.version).join(', ') || '-'}`);
  }
  for (const entry of state.audit.slice(-5)) {
    console.log(`  ${entry.time} ${entry.action} ${entry.id ?? ''} ${entry.version ?? entry.status ?? ''} by ${entry.by}`);
  }
}

function chaos(args) {
  let state = readChaos();
  for (const arg of args) {
    if (arg === 'clear') state = {};
    else if (arg === 'registry-down') state.registryDown = true;
    else if (arg === 'cdn-down') state.cdnDown = true;
    else if (arg === 'oversize') state.oversize = true;
    else if (arg === 'slow') state.slowMs = 15000;
    else if (arg.startsWith('corrupt=')) state.corrupt = [...new Set([...(state.corrupt ?? []), arg.slice(8)])];
    else fail(`Unknown fault: ${arg}`);
  }
  writeChaos(state);
  console.log(`chaos: ${JSON.stringify(state)}`);
}

const { positional, flags } = parse(process.argv.slice(2));
const [command] = positional;
switch (command) {
  case 'publish':
    publish(targets(positional, flags), flags);
    break;
  case 'promote':
    promote(targets(positional, flags), flags);
    break;
  case 'rollback':
    rollback(targets(positional, flags)[0], flags);
    break;
  case 'disable':
  case 'revoke':
  case 'deprecate':
    setStatus(targets(positional, flags)[0], { disable: 'disabled', revoke: 'revoked', deprecate: 'deprecated' }[command], flags);
    break;
  case 'enable':
    setStatus(targets(positional, flags)[0], 'active', flags);
    break;
  case 'status':
    status(flags);
    break;
  case 'chaos':
    chaos(positional.slice(1));
    break;
  default:
    fail('Commands: publish, promote, rollback, disable, enable, revoke, deprecate, status, chaos. See scripts/releases/cli.mjs.');
}
