// HTTPS in front of the demo's development servers, for the release-like
// `staging` Android build, which refuses plain HTTP:
//
//   https://<this machine>:8443        -> http://localhost:8080        (registry)
//   https://<this machine>:9090        -> http://localhost:8090        (published bundles)
//   https://<this machine>:4104..4111  -> http://localhost:3104..3111  (mini-apps)
//
// Run `npm run services` first, then `npm run https`. The certificate comes
// from registry/scripts/tls.mjs. The registry sees X-Forwarded-Proto: https
// and lists the mini-apps at their HTTPS ports.
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const tls = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'registry', '.keys', 'tls');
const credentials = {
  key: readFileSync(path.join(tls, 'server.key')),
  cert: readFileSync(path.join(tls, 'server.pem')),
};

const routes = [[8443, 8080], [9090, 8090]];
for (let port = 3104; port <= 3111; port++) {
  routes.push([port + 1000, port]);
}

for (const [publicPort, target] of routes) {
  https
    .createServer(credentials, (request, response) => {
      const upstream = http.request(
        {
          host: '127.0.0.1',
          port: target,
          method: request.method,
          path: request.url,
          // The Host header is kept, so the registry builds URLs for the name the phone used.
          headers: {
            ...request.headers,
            'x-forwarded-proto': 'https',
            'x-forwarded-port': String(publicPort),
          },
        },
        (answer) => {
          response.writeHead(answer.statusCode ?? 502, answer.headers);
          answer.pipe(response);
        },
      );
      upstream.on('error', (error) => {
        response.writeHead(502, { 'Content-Type': 'text/plain' });
        response.end(`Nothing answered on port ${target}: ${error.message}`);
      });
      request.pipe(upstream);
    })
    .listen(publicPort, () => {
      console.log(`https :${publicPort} -> http :${target}`);
    });
}
