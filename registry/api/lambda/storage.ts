import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Key-value storage for the shell, kept in a JSON file so mini-app data
 * survives closing the app and restarting this server.
 *
 *   GET  /api/storage?key=K                      -> { value: string | null }
 *   POST /api/storage?key=K  { value: string }   stores the value
 *   POST /api/storage?key=K  { value: null }     removes the key
 *
 * A demo: there is one store for everyone and no authentication.
 */
const FILE = path.join(process.cwd(), '.data', 'storage.json');

type Store = Record<string, string>;

async function load(): Promise<Store> {
  let text: string;
  try {
    text = await readFile(FILE, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return {}; // Nothing saved yet.
    }
    // Answering "empty" here would make the next write erase everything.
    throw error;
  }
  return JSON.parse(text) as Store;
}

// Writes are queued so two requests cannot overwrite each other's changes.
let queue: Promise<unknown> = Promise.resolve();

function update(change: (store: Store) => void): Promise<void> {
  const next = queue.then(async () => {
    const store = await load();
    change(store);
    await mkdir(path.dirname(FILE), { recursive: true });
    // Written beside the file and renamed, so a crash cannot leave half a file.
    await writeFile(`${FILE}.tmp`, JSON.stringify(store, null, 2));
    await rename(`${FILE}.tmp`, FILE);
  });
  queue = next.catch(() => undefined);
  return next;
}

export const get = async ({ query }: { query: { key: string } }) => {
  await queue;
  return { value: (await load())[query.key] ?? null };
};

export const post = async ({
  query,
  data,
}: {
  query: { key: string };
  data: { value: string | null };
}) => {
  await update((store) => {
    if (data.value === null) {
      delete store[query.key];
    } else {
      store[query.key] = data.value;
    }
  });
  return { ok: true };
};
