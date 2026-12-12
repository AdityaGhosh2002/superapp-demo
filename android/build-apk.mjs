// Builds an APK. Run through `npm run apk` (debug), `npm run apk:release` or
// `npm run apk:staging`, which build the shell first.
//
//   node android/build-apk.mjs [debug|release|staging] [extra Gradle arguments]
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const windows = process.platform === 'win32';
const gradlew = path.join(here, windows ? 'gradlew.bat' : 'gradlew');

const variants = ['debug', 'release', 'staging'];
const args = process.argv.slice(2);
const variant = variants.includes(args[0]) ? args.shift() : 'debug';
const task = `assemble${variant[0].toUpperCase()}${variant.slice(1)}`;

const result = spawnSync(gradlew, [task, ...args], {
  cwd: here,
  stdio: 'inherit',
  // .bat files only run through a shell on Windows.
  shell: windows,
});
if (result.status === 0) {
  // Unsigned release builds are named app-release-unsigned.apk.
  console.log(`\nAPK in ${path.join(here, 'dist')} (app-${variant}*.apk)`);
}
process.exit(result.status ?? 1);
