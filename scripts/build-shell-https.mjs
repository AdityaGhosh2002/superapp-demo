// Builds the shell pointed at the HTTPS proxy on this machine
// (https://<LAN address>:8443/api/miniapps), for `npm run apk:staging`.
// An explicit SUPERAPP_REGISTRY_URL wins.
import { spawnSync } from 'node:child_process';
import os from 'node:os';

function lanAddress() {
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family === 'IPv4' && !address.internal) return address.address;
    }
  }
  return 'localhost';
}

const url = process.env.SUPERAPP_REGISTRY_URL ?? `https://${lanAddress()}:8443/api/miniapps`;
console.log(`Shell registry: ${url}`);
const result = spawnSync('npm', ['run', 'build', '-w', '@superapp/demo-shell'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, SUPERAPP_REGISTRY_URL: url },
});
process.exit(result.status ?? 1);
