// Creates the registry's signing key pair once, if it does not exist yet:
//   .keys/demo-1.private.pem   used by the registry to sign the mini-app list (never commit)
//   .keys/demo-1.public.pem    built into the Android app, which verifies the list
// `npm run apk` runs this first, so the app and the registry always share a pair.
// To rotate: delete .keys, run this again, rebuild the app.
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const KEY_ID = 'demo-1';
const folder = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.keys');
const privateFile = path.join(folder, `${KEY_ID}.private.pem`);
const publicFile = path.join(folder, `${KEY_ID}.public.pem`);

if (existsSync(privateFile) && existsSync(publicFile)) {
  console.log(`Signing key ${KEY_ID} already exists in ${folder}`);
} else {
  mkdirSync(folder, { recursive: true });
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  writeFileSync(privateFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  writeFileSync(publicFile, publicKey.export({ type: 'spki', format: 'pem' }));
  console.log(`Created signing key ${KEY_ID} in ${folder}`);
}
