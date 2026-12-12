// Creates a development certificate authority and a server certificate for
// this machine, for trying the release-like `staging` Android build over HTTPS
// (release builds refuse plain HTTP). Needs `openssl` on the PATH; Git for
// Windows, macOS and Linux include it.
//
//   .keys/tls/dev-ca.pem      the CA; the staging APK trusts it (never commit the .key)
//   .keys/tls/server.pem/.key served by scripts/https-proxy.mjs
//
// The CA is created once. The server certificate is issued again whenever
// this machine's LAN address is not in it.
import { spawnSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** This machine's LAN IPv4 address, as defineShellConfig picks it. */
function lanAddress() {
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family === 'IPv4' && !address.internal) return address.address;
    }
  }
  return '127.0.0.1';
}

const folder = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.keys', 'tls');
const file = (name) => path.join(folder, name);

function openssl(...args) {
  const result = spawnSync('openssl', args, { cwd: folder, encoding: 'utf8' });
  if (result.error || result.status !== 0) {
    throw new Error(
      `openssl ${args[0]} failed: ${result.error?.message ?? result.stderr}\n` +
        'Install OpenSSL (it comes with Git for Windows) and try again.',
    );
  }
}

mkdirSync(folder, { recursive: true });

if (!existsSync(file('dev-ca.pem')) || !existsSync(file('dev-ca.key'))) {
  openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', 'dev-ca.key');
  openssl(
    'req', '-x509', '-new', '-key', 'dev-ca.key', '-sha256', '-days', '3650',
    '-subj', '/CN=Super App demo development CA',
    '-addext', 'basicConstraints=critical,CA:TRUE',
    '-addext', 'keyUsage=critical,keyCertSign,cRLSign',
    '-out', 'dev-ca.pem',
  );
  console.log(`Created a development CA in ${folder}`);
}

const ip = lanAddress();
const names = ['localhost'];
const ips = [...new Set([ip, '127.0.0.1', '10.0.2.2'].filter((a) => /^\d+\.\d+\.\d+\.\d+$/.test(a)))];

function serverCertCovers() {
  if (!existsSync(file('server.pem')) || !existsSync(file('server.key'))) {
    return false;
  }
  const cert = new X509Certificate(readFileSync(file('server.pem')));
  const valid = new Date(cert.validTo).getTime() > Date.now() + 7 * 24 * 3600 * 1000;
  return valid && ips.every((a) => cert.subjectAltName?.includes(`IP Address:${a}`));
}

if (serverCertCovers()) {
  console.log(`TLS certificate for ${ips.join(', ')} already exists in ${folder}`);
} else {
  const ext = [
    'basicConstraints=CA:FALSE',
    'keyUsage=critical,digitalSignature',
    'extendedKeyUsage=serverAuth',
    `subjectAltName=${[...names.map((n) => `DNS:${n}`), ...ips.map((a) => `IP:${a}`)].join(',')}`,
  ].join('\n');
  writeFileSync(file('server.ext'), ext);
  openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', 'server.key');
  openssl('req', '-new', '-key', 'server.key', '-subj', '/CN=superapp-dev', '-out', 'server.csr');
  openssl(
    'x509', '-req', '-in', 'server.csr', '-CA', 'dev-ca.pem', '-CAkey', 'dev-ca.key',
    '-CAcreateserial', '-days', '397', '-sha256', '-extfile', 'server.ext', '-out', 'server.pem',
  );
  rmSync(file('server.csr'), { force: true });
  console.log(`Issued a TLS certificate for ${ips.join(', ')} in ${folder}`);
}
