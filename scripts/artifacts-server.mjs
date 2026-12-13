// Serves the release store's bundles (registry/.releases/artifacts) on
// :8090, as a CDN would. Files never change once published, so they are
// cacheable forever. Faults from `npm run release -- chaos` apply here:
// cdn-down answers 503, corrupt=<id> changes that mini-app's bytes, so its
// digest no longer matches.
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { ARTIFACTS, readChaos } from './releases/store.mjs';

const PORT = Number(process.env.ARTIFACTS_PORT ?? 8090);
const FILE = /^\/([a-z0-9-]+)\/(\d+\.\d+\.\d+-[0-9a-f]{12}\.lynx\.bundle)$/;

http
  .createServer((request, response) => {
    const match = FILE.exec(new URL(request.url ?? '/', 'http://x').pathname);
    const chaos = readChaos();
    if (chaos.cdnDown) {
      response.writeHead(503, { 'Content-Type': 'text/plain' }).end('Bundle server down (chaos).');
      return;
    }
    const file = match && path.join(ARTIFACTS, match[1], match[2]);
    if (!file || !existsSync(file)) {
      response.writeHead(404, { 'Content-Type': 'text/plain' }).end('No such bundle.');
      return;
    }
    const headers = {
      'Content-Type': 'application/octet-stream',
      'Cache-Control': 'public, max-age=31536000, immutable',
    };
    if (chaos.corrupt?.includes(match[1])) {
      const bytes = readFileSync(file);
      bytes[bytes.length - 1] ^= 0xff;
      response.writeHead(200, { ...headers, 'Content-Length': bytes.length }).end(bytes);
      return;
    }
    response.writeHead(200, { ...headers, 'Content-Length': statSync(file).size });
    createReadStream(file).pipe(response);
  })
  .listen(PORT, () => console.log(`artifacts on :${PORT}`));
