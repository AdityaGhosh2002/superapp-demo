import { useEffect, useSyncExternalStore } from '@lynx-js/react';
import type { HostApi } from '@superapp/framework';
import { bridgeStore } from '@superapp/framework/miniapp';
import { createStore } from 'zustand/vanilla';

const HISTORY_LENGTH = 10;

export interface GameScores {
  best: number;
  /** Final scores of recent games, newest first. */
  history: number[];
}

interface ScoreState {
  /** Score of the game in progress. */
  current: number;
  /** Scores per game, keyed by the game's mini-app id. */
  byGame: Record<string, GameScores>;
  setCurrent(score: number): void;
  /** Records a finished game. Returns whether it set a new best for that game. */
  record(game: string, score: number): boolean;
}

export const NO_SCORES: GameScores = { best: 0, history: [] };

// This mini-app's own store, built with Zustand. The embedded bar and the
// history page are two instances of the same bundle and share it.
export const scoreStore = createStore<ScoreState>()((set, get) => ({
  current: 0,
  byGame: {},
  setCurrent: (score) => set({ current: score }),
  record: (game, score) => {
    const previous = get().byGame[game] ?? NO_SCORES;
    set((state) => ({
      byGame: {
        ...state.byGame,
        [game]: {
          best: Math.max(previous.best, score),
          history: [score, ...previous.history].slice(0, HISTORY_LENGTH),
        },
      },
    }));
    return score > previous.best;
  },
}));

type ScoreHost = Pick<HostApi, 'state' | 'events' | 'storage' | 'toast' | 'sql'>;

/**
 * The `plays` table in the shared database: one row per finished game, for
 * any mini-app that wants to query them. The Leaderboard mini-app reads it.
 */
const CREATE_PLAYS = `
  CREATE TABLE IF NOT EXISTS plays (
    id        INTEGER PRIMARY KEY,
    game      TEXT    NOT NULL,
    score     INTEGER NOT NULL,
    played_at INTEGER NOT NULL
  )`;

function logPlay(host: ScoreHost, game: string, score: number): void {
  host.sql
    .batch([
      { sql: CREATE_PLAYS },
      {
        sql: 'INSERT INTO plays (game, score, played_at) VALUES (?, ?, ?)',
        params: [game, score, Date.now()],
      },
    ])
    // Scores still work in a shell that has no database.
    .catch((error: unknown) => console.warn('[scores] play not logged:', error));
}

let connected = false;

/**
 * Connects the store to the shell once, however many instances mount. It is
 * never disconnected: games should be recorded even while no score screen
 * is showing.
 */
function connect(host: ScoreHost): void {
  if (connected) {
    return;
  }
  connected = true;

  // This mini-app does not know which games exist. It only follows the shared
  // `game:score` value and the `game:over` event.
  bridgeStore(host, scoreStore, {
    consume: {
      'game:score': (value) =>
        scoreStore.getState().setCurrent(Number(value) || 0),
    },
    on: {
      'game:over': (payload) => {
        const { game, score } = (payload ?? {}) as {
          game?: string;
          score?: number;
        };
        if (!game) {
          return;
        }
        const points = Number(score) || 0;
        logPlay(host, game, points);
        if (scoreStore.getState().record(game, points)) {
          host.toast(`New high score: ${points}`);
        }
      },
    },
  });

  // Scores are kept in this mini-app's private storage.
  void host.storage.get('scores').then((saved) => {
    if (saved) {
      scoreStore.setState({
        byGame: JSON.parse(saved) as ScoreState['byGame'],
      });
    }
  });
  scoreStore.subscribe((state, previous) => {
    if (state.byGame !== previous.byGame) {
      void host.storage.set('scores', JSON.stringify(state.byGame));
    }
  });
}

export function useScores(host: ScoreHost): ScoreState {
  useEffect(() => connect(host), [host]);
  return useSyncExternalStore(scoreStore.subscribe, scoreStore.getState);
}
