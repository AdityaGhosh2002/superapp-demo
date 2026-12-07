import type { MiniAppProps } from '@superapp/framework';

import './App.css';

/**
 * The page a game is played on. It contains no game, controls or scoring of
 * its own: it is a layout that embeds three other mini-apps.
 *
 * `params.game` is the id of the game to play. Any mini-app tagged `game` in
 * the registry works, so adding a game needs no change here.
 */
export function App({ host, params, Embed }: MiniAppProps) {
  const game = host.catalog
    .list()
    .find((entry) => entry.id === params?.game && entry.tags?.includes('game'));

  if (!game) {
    return (
      <view className="Arcade__missing">
        <text className="Arcade__text">
          {params?.game
            ? `There is no game called "${params.game}".`
            : 'No game was chosen.'}
        </text>
      </view>
    );
  }

  return (
    // Not a scroll view: a game's web view must not sit inside one.
    <view className="Arcade">
      <text className="Arcade__title">{game.name}</text>
      <Embed id="highscore" params={{ game: game.id }} />
      <view className="Arcade__stage">
        <Embed id={game.id} />
      </view>
      {/* Each game says in the registry which keys it needs. */}
      <Embed id="controller" params={{ layout: game.meta?.controls ?? 'dpad' }} />
    </view>
  );
}
