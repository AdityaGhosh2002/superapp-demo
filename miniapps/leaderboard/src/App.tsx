import { useEffect, useState } from '@lynx-js/react';
import type { MiniAppProps } from '@superapp/framework';
import { useSqlQuery } from '@superapp/framework/miniapp';

import './App.css';
import { plays } from './plays.js';

interface TopRow {
  id: number;
  game: string;
  score: number;
}

interface GameRow {
  game: string;
  games: number;
  best: number;
  average: number;
}

const TOP = 'SELECT id, game, score FROM plays ORDER BY score DESC, id DESC LIMIT ?';
const BY_GAME = `
  SELECT game, COUNT(*) AS games, MAX(score) AS best, ROUND(AVG(score), 1) AS average
  FROM plays GROUP BY game ORDER BY best DESC`;

/**
 * The leaderboard keeps no state of its own. Everything it shows is a query
 * on the shared database, which re-runs whenever another mini-app writes.
 */
export function App(props: MiniAppProps) {
  const { host } = props;
  const [status, setStatus] = useState<'starting' | 'ready' | string>('starting');

  useEffect(() => {
    let current = true;
    plays(host).then(
      () => current && setStatus('ready'),
      (error: unknown) =>
        current && setStatus(error instanceof Error ? error.message : String(error)),
    );
    return () => {
      current = false;
    };
  }, [host]);

  if (status === 'ready') {
    return <Board {...props} />;
  }
  return (
    <view className="Top">
      <text className="Top__title">Top scores</text>
      <text className="Top__empty">
        {status === 'starting' ? 'Opening the database…' : `Database unavailable: ${status}`}
      </text>
    </view>
  );
}

function Board({ mode, host }: MiniAppProps) {
  const top = useSqlQuery<TopRow>(host, TOP, [mode === 'embedded' ? 3 : 10]);
  const byGame = useSqlQuery<GameRow>(host, BY_GAME);
  const names = new Map(host.catalog.list().map((entry) => [entry.id, entry.name]));
  const nameOf = (game: string) => names.get(game) ?? game;

  const ranking = top.rows.map((row, index) => (
    <view key={row.id} className="Rank">
      <text className="Rank__place">{index + 1}</text>
      <text className="Rank__game">{nameOf(row.game)}</text>
      <text className="Rank__score">{row.score}</text>
    </view>
  ));
  const empty = !top.loading && top.rows.length === 0 && (
    <text className="Top__empty">No finished games yet.</text>
  );
  const failed = top.error && <text className="Top__empty">{top.error}</text>;

  if (mode === 'embedded') {
    return (
      <view className="Top" bindtap={() => host.open('leaderboard')}>
        <view className="Top__header">
          <text className="Top__title">Top scores</text>
          <text className="Top__link">Leaderboard</text>
        </view>
        {ranking}
        {empty}
        {failed}
      </view>
    );
  }

  const total = byGame.rows.reduce((sum, row) => sum + row.games, 0);

  return (
    <scroll-view className="Board" scroll-orientation="vertical">
      <text className="Board__heading">Top 10</text>
      {ranking}
      {empty}
      {failed}

      <text className="Board__heading">By game</text>
      {byGame.rows.map((row) => (
        <view key={row.game} className="Rank">
          <text className="Rank__game">{nameOf(row.game)}</text>
          <text className="Rank__cell">Played {row.games}</text>
          <text className="Rank__cell">Best {row.best}</text>
          <text className="Rank__cell">Avg {row.average}</text>
        </view>
      ))}

      <text className="Board__note">
        {total === 1 ? '1 game' : `${total} games`} in the shared database, written by Scores.
      </text>
      {total > 0 && (
        // Every mini-app showing this table updates, wherever it is mounted.
        <view className="Board__clear" bindtap={() => void host.sql.run('DELETE FROM plays')}>
          <text className="Board__clearText">Clear the leaderboard</text>
        </view>
      )}
    </scroll-view>
  );
}
