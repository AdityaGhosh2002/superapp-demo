import type { MiniAppProps } from '@superapp/framework';

import './App.css';
import { NO_SCORES, useScores } from './store.js';

/**
 * High scores supports both modes. Embedded, it is a score bar for the game
 * named in `params.game`. As a page, it is the score history of every game.
 */
export function App({ mode, host, params }: MiniAppProps) {
  const { current, byGame } = useScores(host);

  if (mode === 'embedded') {
    const { best } = byGame[params?.game ?? ''] ?? NO_SCORES;
    return (
      <view className="Bar" bindtap={() => host.open('highscore')}>
        <view className="Bar__cell">
          <text className="Bar__label">Score</text>
          <text className="Bar__value">{current}</text>
        </view>
        <view className="Bar__cell">
          <text className="Bar__label">Best</text>
          <text className="Bar__value">{Math.max(best, current)}</text>
        </view>
        <text className="Bar__link">History</text>
      </view>
    );
  }

  // The catalog turns game ids into names.
  const names = new Map(
    host.catalog.list().map((entry) => [entry.id, entry.name]),
  );
  const games = Object.entries(byGame);

  return (
    <scroll-view className="Scores" scroll-orientation="vertical">
      {games.length === 0 && (
        <text className="Scores__empty">
          No finished games yet. Scores appear here after your first game ends.
        </text>
      )}
      {games.map(([game, { best, history }]) => (
        <view key={game} className="Scores__game">
          <text className="Scores__name">{names.get(game) ?? game}</text>
          <text className="Scores__label">Best score</text>
          <text className="Scores__best">{best}</text>

          <text className="Scores__heading">Recent games</text>
          {history.map((score, index) => (
            // Newest first, so a row's distance from the end is a stable key.
            <view key={history.length - index} className="Row">
              <text className="Row__label">
                {index === 0 ? 'Last game' : `${index + 1} games ago`}
              </text>
              <text
                className={score === best ? 'Row__score Row__score--best' : 'Row__score'}
              >
                {score}
              </text>
            </view>
          ))}
        </view>
      ))}
    </scroll-view>
  );
}
