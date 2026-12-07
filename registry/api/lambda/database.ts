import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Keeps the shell's shared SQL database between runs of the app. The database
 * itself runs inside the app; this only stores its latest copy, as an
 * ordinary SQLite file that any SQLite tool can open.
 *
 *   GET  /api/database                       -> { snapshot: base64 | null }
 *   POST /api/database  { snapshot: base64 } replaces the saved copy
 *
 * A demo: there is one database for everyone and no authentication.
 */
const FILE = path.join(process.cwd(), '.data', 'shared.sqlite');
const SQLITE_HEADER = 'SQLite format 3\u0000';

// Saves are queued so an older copy cannot land on top of a newer one.
let queue: Promise<unknown> = Promise.resolve();

export const get = async () => {
  await queue;
  try {
    return { snapshot: (await readFile(FILE)).toString('base64') };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { snapshot: null };
    }
    // Answering "none" here would make the app start empty and overwrite the file.
    throw error;
  }
};

export const post = async ({ data }: { data: { snapshot: string } }) => {
  const file = Buffer.from(String(data?.snapshot ?? ''), 'base64');
  if (file.subarray(0, SQLITE_HEADER.length).toString('latin1') !== SQLITE_HEADER) {
    return { ok: false, error: 'Not a SQLite database.' };
  }
  const next = queue.then(async () => {
    await mkdir(path.dirname(FILE), { recursive: true });
    // Written beside the file and renamed, so a crash cannot leave half a database.
    await writeFile(`${FILE}.tmp`, file);
    await rename(`${FILE}.tmp`, FILE);
  });
  queue = next.catch(() => undefined);
  await next;
  return { ok: true, bytes: file.length };
};
