// Deploy-cycle tests on an Android emulator or device: publishes releases
// to a fresh `e2e` channel, restarts the app, and checks what it did from
// the telemetry lines lynx-superapp writes to Logcat ("[superapp] <type> {json}").
// Lynx draws its own views, which uiautomator cannot read, so what is on
// screen is saved as screenshots in android/dist/e2e/ for a person to look at.
//
//   npm run services            # registry :8080, artifacts :8090, mini-apps
//   npm run e2e:android         # one emulator or device connected over adb
//
// Options: --skip-build (reuse the last e2e APK), --only <n,n> (scenarios),
// --serial <adb serial>. The app is reinstalled: its data on the device is lost.
// The mini-app servers are not used: every bundle comes from the artifact server.
//
// Not covered here, and covered by unit tests instead: a failed save of the
// registry sequence (framework test/delivery.test.js), an unsigned saved
// list after an upgrade (same), the eviction order of a full bundle cache
// (android BundleSourceTest).
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CHANNELS, readChannel, writeChaos } from '../releases/store.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PACKAGE = 'com.superapp.demo';
const CHANNEL = 'e2e';
const ARGS = process.argv.slice(2);
const flag = (name) => {
  const index = ARGS.indexOf(`--${name}`);
  return index === -1 ? undefined : (ARGS[index + 1] ?? true);
};
const ONLY = flag('only') ? String(flag('only')).split(',').map(Number) : null;

function sdkTool(...parts) {
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? path.join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk');
  const file = path.join(sdk, ...parts);
  return existsSync(file) || existsSync(`${file}.exe`) ? file : parts.at(-1);
}
const ADB = sdkTool('platform-tools', 'adb');
const SERIAL = flag('serial');

function adb(...args) {
  return execFileSync(ADB, [...(SERIAL ? ['-s', SERIAL] : []), ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, MSYS_NO_PATHCONV: '1' },
  });
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32', ...options });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed`);
  }
}

const release = (...args) => run('node', ['scripts/releases/cli.mjs', ...args, '--channel', CHANNEL]);
const chaos = (...faults) => run('node', ['scripts/releases/cli.mjs', 'chaos', ...faults]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// --- Reading what the app did ----------------------------------------------

/** Telemetry records logged since the last restart, oldest first. */
function telemetry() {
  const records = [];
  for (const line of adb('logcat', '-d', '-v', 'raw').split(/\r?\n/)) {
    const match = /\[superapp\] ([a-z.]+) (\{.*\})"?\s*$/.exec(line);
    if (match) {
      try {
        records.push({ type: match[1], ...JSON.parse(match[2]) });
      } catch {
        // A line cut short by the log buffer.
      }
    }
  }
  return records;
}

function logcatText() {
  return adb('logcat', '-d', '-v', 'raw');
}

/** Saves what is on screen to android/dist/e2e/<name>.png. */
function screenshot(name) {
  const folder = path.join(ROOT, 'android', 'dist', 'e2e');
  mkdirSync(folder, { recursive: true });
  const png = execFileSync(ADB, [...(SERIAL ? ['-s', SERIAL] : []), 'exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024 });
  writeFileSync(path.join(folder, `${name}.png`), png);
  console.log(`   screenshot: android/dist/e2e/${name}.png`);
}

/** Waits until `check(records)` returns something truthy. */
async function waitFor(description, check, timeout = 40000) {
  const until = Date.now() + timeout;
  let last;
  while (Date.now() < until) {
    last = telemetry();
    const found = check(last);
    if (found) {
      return found;
    }
    await sleep(1000);
  }
  const seen = last?.map((record) => `${record.type} ${record.miniAppId ?? ''} ${record.version ?? ''} ${record.result ?? record.reason ?? ''}`).join('\n    ');
  throw new Error(`Timed out waiting for ${description}. Seen:\n    ${seen || '(nothing)'}`);
}

const find = (type, fields = {}) => (records) =>
  records.find((record) => record.type === type && Object.entries(fields).every(([key, value]) => record[key] === value));

/** Stops the app, clears the log, starts it again. */
async function restart() {
  adb('shell', 'am', 'force-stop', PACKAGE);
  adb('logcat', '-c');
  adb('shell', 'am', 'start', '-n', `${PACKAGE}/.MainActivity`);
  await sleep(1500);
}

function sequence() {
  return readChannel(CHANNEL).sequence;
}

// --- Setup ---------------------------------------------------------------------

function buildPromo(broken) {
  run('npm', ['run', 'build', '-w', '@superapp/demo-promo'], { env: { ...process.env, PROMO_BROKEN: broken ? '1' : '' } });
}

async function setup() {
  adb('get-state');
  writeChaos({});
  rmSync(path.join(CHANNELS, `${CHANNEL}.json`), { force: true });
  if (!flag('skip-build')) {
    run('npm', ['run', 'build']);
  }
  buildPromo(false);
  release('publish', '--all');
  if (!flag('skip-build')) {
    run('npm', ['run', 'keys', '-w', '@superapp/demo-registry']);
    // 10.0.2.2 is the computer, seen from the emulator.
    run('npm', ['run', 'build', '-w', '@superapp/demo-shell'], {
      env: { ...process.env, SUPERAPP_REGISTRY_URL: `http://10.0.2.2:8080/api/miniapps?channel=${CHANNEL}` },
    });
    run('node', ['android/build-apk.mjs', 'debug']);
  }
  spawnSync(ADB, [...(SERIAL ? ['-s', SERIAL] : []), 'uninstall', PACKAGE], { stdio: 'ignore' });
  adb('install', path.join(ROOT, 'android', 'dist', 'app-debug.apk'));
}

// --- Scenarios ----------------------------------------------------------------

const scenarios = [
  ['Fresh install: the shell loads the signed list and the home mini-apps', async () => {
    await restart();
    const load = await waitFor('the registry list from the network', find('registry.load', { result: 'ok', from: 'network' }));
    if (load.sequence !== sequence()) throw new Error(`sequence ${load.sequence}, channel at ${sequence()}`);
    await waitFor('promo 0.1.0 to load', find('bundle.load', { miniAppId: 'promo', version: '0.1.0', result: 'ok' }));
    await waitFor('promo to become known good through host.ready()', find('release.healthy', { miniAppId: 'promo', via: 'ready' }));
    const record = telemetry().find((entry) => entry.type === 'bundle.load');
    if (record.context.shellVersion !== '1.0.0' || record.context.hostApiVersion !== '1.1') {
      throw new Error(`context ${JSON.stringify(record.context)}`);
    }
  }],
  ['A new valid release replaces the old one', async () => {
    release('publish', 'promo', '--version', '0.2.0');
    await restart();
    await waitFor('promo 0.2.0 to load', find('bundle.load', { miniAppId: 'promo', version: '0.2.0', result: 'ok' }));
    await waitFor('promo 0.2.0 to become known good', find('release.healthy', { miniAppId: 'promo', version: '0.2.0' }));
  }],
  ['A release that passes its digest but crashes: three failures, then back to the known-good one', async () => {
    buildPromo(true);
    release('publish', 'promo', '--version', '0.3.0');
    buildPromo(false);
    for (let attempt = 1; attempt <= 3; attempt++) {
      await restart();
      await waitFor(`failure ${attempt} of promo 0.3.0`, find('release.failed', { miniAppId: 'promo', version: '0.3.0', failures: attempt }));
    }
    await waitFor('the shell to fall back to 0.2.0', find('release.fallback', { miniAppId: 'promo', runningVersion: '0.2.0', reason: 'failing' }));
    await waitFor('promo 0.2.0 to load again', find('bundle.load', { miniAppId: 'promo', version: '0.2.0', result: 'ok' }));
    await restart();
    await waitFor('0.2.0 again after a restart, without trying 0.3.0', (records) =>
      find('bundle.load', { miniAppId: 'promo', version: '0.2.0', result: 'ok' })(records) &&
      !records.some((record) => record.type === 'bundle.load' && record.version === '0.3.0'));
  }],
  ['A rollback is a new list with a higher sequence that lists the earlier release', async () => {
    const before = sequence();
    release('rollback', 'promo', '--to', '0.2.0');
    await restart();
    const load = await waitFor('the rolled-back list', find('registry.load', { result: 'ok', from: 'network' }));
    if (!(load.sequence > before)) throw new Error(`sequence ${load.sequence} is not above ${before}`);
    await waitFor('promo 0.2.0, listed, no fallback', (records) =>
      find('bundle.load', { miniAppId: 'promo', version: '0.2.0', result: 'ok' })(records) &&
      !records.some((record) => record.type === 'release.fallback' && record.miniAppId === 'promo'));
  }],
  ['A bundle whose bytes do not match its digest is refused', async () => {
    release('publish', 'promo', '--version', '0.4.0');
    chaos('corrupt=promo');
    try {
      await restart();
      await waitFor('the corrupted download to be refused', (records) =>
        records.find((record) => record.type === 'bundle.fetch' && record.miniAppId === 'promo' && record.result === 'error' && /digest/.test(record.errorMessage ?? '')));
      await waitFor('promo 0.4.0 to fail to load', find('bundle.load', { miniAppId: 'promo', version: '0.4.0', result: 'error' }));
    } finally {
      chaos('clear');
    }
  }],
  ['A release for a newer shell is not loaded; the newest compatible one runs', async () => {
    release('publish', 'promo', '--version', '0.5.0', '--min-shell', '9.0.0');
    await restart();
    await waitFor('a compatibility fallback', find('release.fallback', { miniAppId: 'promo', listedVersion: '0.5.0', reason: 'compatibility' }));
    await waitFor('promo 0.4.0 to load', find('bundle.load', { miniAppId: 'promo', version: '0.4.0', result: 'ok' }));
  }],
  ['A disabled mini-app shows the shell\'s unavailable message', async () => {
    release('disable', 'promo');
    try {
      await restart();
      await waitFor('promo to be unavailable', find('release.unavailable', { miniAppId: 'promo', reason: 'disabled' }));
      await sleep(1000);
      screenshot('07-disabled'); // shows "Promo is switched off for now"
    } finally {
      release('enable', 'promo');
    }
  }],
  ['Registry down: the saved list and kept bundles are used', async () => {
    // First a fresh list, saved on the phone, with promo enabled again.
    await restart();
    await waitFor('a fresh list', find('registry.load', { result: 'ok', from: 'network', sequence: sequence() }));
    await waitFor('promo to load', find('bundle.load', { miniAppId: 'promo', result: 'ok' }));
    chaos('registry-down');
    try {
      await restart();
      await waitFor('the saved list', find('registry.load', { result: 'ok', from: 'cache' }));
      await waitFor('promo to load from the saved list', find('bundle.load', { miniAppId: 'promo', result: 'ok' }));
    } finally {
      chaos('clear');
    }
  }],
  ['Bundle server down, registry up: kept copies are used', async () => {
    chaos('cdn-down');
    try {
      await restart();
      await waitFor('a kept copy of promo', find('bundle.fetch', { miniAppId: 'promo', source: 'cache', result: 'ok' }));
      await waitFor('promo to load', find('bundle.load', { miniAppId: 'promo', result: 'ok' }));
    } finally {
      chaos('clear');
    }
  }],
  ['An oversized registry answer is refused; the saved list is used', async () => {
    chaos('oversize');
    try {
      await restart();
      await waitFor('a too-large refusal', find('registry.load', { from: 'cache', errorCode: 'too-large' }));
    } finally {
      chaos('clear');
    }
  }],
  ['A stalled registry times out; the saved list is used', async () => {
    chaos('slow');
    try {
      await restart();
      await waitFor('a timeout', find('registry.load', { from: 'cache', errorCode: 'timeout' }), 40000);
    } finally {
      chaos('clear');
    }
  }],
  ['A revoked mini-app is not shown and its kept bundles are deleted', async () => {
    release('revoke', 'dodge');
    try {
      await restart();
      await waitFor('dodge to be revoked', find('release.unavailable', { miniAppId: 'dodge', reason: 'revoked' }));
      const until = Date.now() + 15000;
      while (!/Revoked: deleted [1-9]\d* kept copies of .*\/dodge\//.test(logcatText())) {
        if (Date.now() > until) throw new Error('the kept dodge bundles were not deleted');
        await sleep(1000);
      }
    } finally {
      release('enable', 'dodge');
    }
  }],
];

// --- Main -----------------------------------------------------------------------

await setup();
const results = [];
for (const [index, [name, scenario]] of scenarios.entries()) {
  const number = index + 1;
  if (ONLY && !ONLY.includes(number)) {
    continue;
  }
  process.stdout.write(`\n${number}. ${name}\n`);
  try {
    await scenario();
    results.push([number, name, 'passed']);
    console.log('   passed');
  } catch (error) {
    results.push([number, name, `FAILED: ${error.message}`]);
    console.log(`   FAILED: ${error.message}`);
  }
}
writeChaos({});
console.log('\nSummary');
for (const [number, name, outcome] of results) {
  console.log(`${String(number).padStart(3)}. ${outcome === 'passed' ? 'passed' : 'FAILED'}  ${name}`);
}
process.exit(results.every(([, , outcome]) => outcome === 'passed') ? 0 : 1);
