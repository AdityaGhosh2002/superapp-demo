import { useEffect, useSyncExternalStore } from '@lynx-js/react';
import type { HostApi } from '@superapp/framework';
import { bridgeStore } from '@superapp/framework/miniapp';
import { legacy_createStore as createStore } from 'redux';

const RECENT_LENGTH = 8;

export interface GameStats {
  plays: number;
  best: number;
  /** Sum of all final scores, for the average. */
  total: number;
}

export interface StatsState {
  /** Stats per game, keyed by the game's mini-app id. */
  games: Record<string, GameStats>;
  /** The latest finished games, newest first. */
  recent: { game: string; score: number }[];
}

type Action =
  | { type: 'gameFinished'; game: string; score: number }
  | { type: 'restored'; state: StatsState };

const INITIAL: StatsState = { games: {}, recent: [] };

function reducer(state: StatsState = INITIAL, action: Action): StatsState {
  switch (action.type) {
    case 'gameFinished': {
      const { game, score } = action;
      const stats = state.games[game] ?? { plays: 0, best: 0, total: 0 };
      return {
        games: {
          ...state.games,
          [game]: {
            plays: stats.plays + 1,
            best: Math.max(stats.best, score),
            total: stats.total + score,
          },
        },
        recent: [{ game, score }, ...state.recent].slice(0, RECENT_LENGTH),
      };
    }
    case 'restored':
      return action.state;
    default:
      return state;
  }
}

// This mini-app's own store, built with Redux. The scores mini-app uses
// Zustand; the framework's bridge works with both.
export const statsStore = createStore(reducer);

type StatsHost = Pick<HostApi, 'events' | 'state' | 'storage'>;

let connected = false;

/**
 * Connects the store to the shell once, however many instances mount. It is
 * never disconnected: games should be counted while the player is on the
 * game page, not this one.
 */
function connect(host: StatsHost): void {
  if (connected) {
    return;
  }
  connected = true;

  // The dashboard keeps its own tally from the same event the scores mini-app
  // listens to. Neither reads the other's data.
  bridgeStore(host, statsStore, {
    on: {
      'game:over': (payload) => {
        const { game, score } = (payload ?? {}) as {
          game?: string;
          score?: number;
        };
        if (game) {
          statsStore.dispatch({
            type: 'gameFinished',
            game,
            score: Number(score) || 0,
          });
        }
      },
    },
  });

  void host.storage.get('stats').then((saved) => {
    if (saved) {
      statsStore.dispatch({
        type: 'restored',
        state: JSON.parse(saved) as StatsState,
      });
    }
  });
  statsStore.subscribe(() => {
    void host.storage.set('stats', JSON.stringify(statsStore.getState()));
  });
}

export function useStats(host: StatsHost): StatsState {
  useEffect(() => connect(host), [host]);
  return useSyncExternalStore(statsStore.subscribe, statsStore.getState);
}
