// Builds the debug APK. Run through `npm run apk`, which builds the shell first.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const windows = process.platform === 'win32';
const gradlew = path.join(here, windows ? 'gradlew.bat' : 'gradlew');

const result = spawnSync(gradlew, ['assembleDebug', ...process.argv.slice(2)], {
  cwd: here,
  stdio: 'inherit',
  // .bat files only run through a shell on Windows.
  shell: windows,
});
if (result.status === 0) {
  console.log(`\nAPK: ${path.join(here, 'dist', 'app-debug.apk')}`);
}
process.exit(result.status ?? 1);
