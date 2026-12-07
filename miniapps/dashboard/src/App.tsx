import type { MiniAppProps } from '@superapp/framework';

import './App.css';
import { useStats } from './store.js';
import type { GameStats } from './store.js';

const NO_STATS: GameStats = { plays: 0, best: 0, total: 0 };

/**
 * The game dashboard supports both modes. Embedded, it is the home screen's
 * game library with a line of stats per game. As a page, it is the full stats.
 *
 * The list of games comes from the registry: every mini-app tagged `game`.
 */
export function App({ mode, host }: MiniAppProps) {
  const { games, recent } = useStats(host);
  const catalog = host.catalog.list();
  const library = catalog.filter((entry) => entry.tags?.includes('game'));
  const nameOf = (id: string) =>
    catalog.find((entry) => entry.id === id)?.name ?? id;

  const all = Object.values(games);
  const totalPlays = all.reduce((sum, stats) => sum + stats.plays, 0);

  if (mode === 'embedded') {
    return (
      <view className="Library">
        <view className="Library__header">
          <text className="Library__title">Games</text>
          <text className="Library__link" bindtap={() => host.open('dashboard')}>
            {totalPlays === 1 ? '1 game played' : `${totalPlays} games played`} ·
            Stats
          </text>
        </view>

        {library.map((game) => {
          const stats = games[game.id] ?? NO_STATS;
          return (
            <view
              key={game.id}
              className="GameCard"
              // Games open on the arcade page, which is another mini-app.
              bindtap={() => host.open('arcade', { game: game.id })}
            >
              <view className="GameCard__icon" style={{ backgroundColor: game.color }}>
                <text className="GameCard__letter">{game.name.charAt(0)}</text>
              </view>
              <view className="GameCard__body">
                <text className="GameCard__name">{game.name}</text>
                <text className="GameCard__description">{game.description}</text>
                <text className="GameCard__stats">
                  {stats.plays === 0
                    ? 'Not played yet'
                    : `Best ${stats.best} · Played ${stats.plays}`}
                </text>
              </view>
              <view className="GameCard__play">
                <text className="GameCard__playText">Play</text>
              </view>
            </view>
          );
        })}
      </view>
    );
  }

  return (
    <scroll-view className="Stats" scroll-orientation="vertical">
      <view className="Stats__summary">
        <view className="Stats__figure">
          <text className="Stats__number">{totalPlays}</text>
          <text className="Stats__caption">Games played</text>
        </view>
        <view className="Stats__figure">
          <text className="Stats__number">
            {all.reduce((top, stats) => Math.max(top, stats.best), 0)}
          </text>
          <text className="Stats__caption">Top score</text>
        </view>
      </view>

      <text className="Stats__heading">By game</text>
      {library.map((game) => {
        const stats = games[game.id] ?? NO_STATS;
        return (
          <view key={game.id} className="Stats__row">
            <text className="Stats__name">{game.name}</text>
            <text className="Stats__cell">Played {stats.plays}</text>
            <text className="Stats__cell">Best {stats.best}</text>
            <text className="Stats__cell">
              Avg {stats.plays === 0 ? 0 : Math.round(stats.total / stats.plays)}
            </text>
          </view>
        );
      })}

      <text className="Stats__heading">Recent games</text>
      {recent.length === 0 && (
        <text className="Stats__empty">No finished games yet.</text>
      )}
      {recent.map((entry, index) => (
        <view key={recent.length - index} className="Stats__row">
          <text className="Stats__name">{nameOf(entry.game)}</text>
          <text className="Stats__cell">{entry.score} points</text>
        </view>
      ))}
    </scroll-view>
  );
}
