import type { HostApi } from '@superapp/framework';

/**
 * The `plays` table in the shared database: one row per finished game.
 * The Scores mini-app writes it and this one reads it. Neither imports the
 * other; they agree on the table the way mini-apps agree on an event topic,
 * so each creates it if it is not there yet.
 */
export const CREATE_PLAYS = `
  CREATE TABLE IF NOT EXISTS plays (
    id        INTEGER PRIMARY KEY,
    game      TEXT    NOT NULL,
    score     INTEGER NOT NULL,
    played_at INTEGER NOT NULL
  )`;

let created: Promise<unknown> | undefined;

/** Resolves once the table exists. Asks the database only the first time. */
export function plays(host: Pick<HostApi, 'sql'>): Promise<unknown> {
  created ??= host.sql.run(CREATE_PLAYS).catch((error: unknown) => {
    created = undefined;
    throw error;
  });
  return created;
}
