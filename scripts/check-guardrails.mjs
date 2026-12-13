// Team guardrails, run in CI after the build (npm run check):
//
// - registry entries: owners, the permissions and ids each owner may use,
//   bundle size budgets raw and gzipped, the preload budget
//   (lynx-superapp/registry's checkRegistry, rules in guardrails.json);
// - the shell bundle's size budget;
// - event topics: `namespace:name`, published only by the teams that own
//   the namespace;
// - mini-apps reach the device only through the host API: no NativeModules.
//
// Needs Node 22.18 or newer (it imports the registry's TypeScript list).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { bundleSizes, checkRegistry } from 'lynx-superapp/registry';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const rules = JSON.parse(readFileSync(path.join(ROOT, 'guardrails.json'), 'utf8'));
const { MINIAPPS } = await import('../registry/shared/registry.ts');

const files = Object.fromEntries(
  MINIAPPS.map((entry) => [
    entry.id,
    path.join(ROOT, 'miniapps', entry.id, 'dist', entry.bundle ?? 'main.lynx.bundle'),
  ]),
);
const problems = checkRegistry(MINIAPPS, rules, await bundleSizes(files));

const shellBytes = statSync(path.join(ROOT, 'shell', 'dist', 'main.lynx.bundle')).size;
if (rules.shellBudget?.bytes !== undefined && shellBytes > rules.shellBudget.bytes) {
  problems.push(`shell: bundle is ${Math.round(shellBytes / 1024)} KB, over its ${Math.round(rules.shellBudget.bytes / 1024)} KB budget`);
}

function sources(folder) {
  return readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(ts|tsx)$/.test(entry.name))
    .map((entry) => path.join(entry.parentPath ?? entry.path, entry.name));
}

const pattern = new RegExp(rules.topics.pattern);
const PUBLISH = /events\.emit\(\s*['"]([^'"]+)['"]/g;
const SUBSCRIBE = /(?:events\.on\(|useHostEvent\(\s*\w+\s*,)\s*['"]([^'"]+)['"]/g;
for (const entry of MINIAPPS) {
  for (const file of sources(path.join(ROOT, 'miniapps', entry.id, 'src'))) {
    const text = readFileSync(file, 'utf8');
    const where = path.relative(ROOT, file).replaceAll('\\', '/');
    for (const [, topic] of text.matchAll(SUBSCRIBE)) {
      if (!pattern.test(topic)) problems.push(`${where}: topic "${topic}" does not match ${rules.topics.pattern}`);
    }
    for (const [, topic] of text.matchAll(PUBLISH)) {
      if (!pattern.test(topic)) {
        problems.push(`${where}: topic "${topic}" does not match ${rules.topics.pattern}`);
        continue;
      }
      const namespace = topic.split(':')[0];
      const owners = rules.topics.publishers[namespace];
      if (!owners?.includes(entry.owner)) {
        problems.push(`${where}: ${entry.owner} may not publish "${topic}" (namespace ${namespace})`);
      }
    }
    if (/\bNativeModules\b/.test(text)) {
      problems.push(`${where}: uses NativeModules directly; go through the host API`);
    }
  }
}

if (problems.length > 0) {
  console.error(`Guardrails: ${problems.length} problem(s)`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`Guardrails: ${MINIAPPS.length} mini-apps and the shell are within the rules.`);
