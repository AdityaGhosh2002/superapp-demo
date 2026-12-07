import type { MiniAppProps } from '@superapp/framework';
import { useHostEvent } from '@superapp/framework/miniapp';
import {
  KEYBOARD_BRIDGE_SCRIPT,
  keyPressScript,
  useWebview,
} from '@superapp/framework/webview';
import type { KeyPhase } from '@superapp/framework/webview';

import './App.css';
import { SNAKE_ADAPTER_SCRIPT } from './snakeAdapter.js';
import type { SnakeMessage } from './snakeAdapter.js';
import snakeHtml from './vendor/snake.html?raw';

/** This mini-app's id in the registry, sent with its results. */
const GAME_ID = 'snake';

/**
 * Runs an unmodified open-source HTML5 game in a web view.
 * It has no controls and keeps no scores of its own: key presses arrive from
 * whichever mini-app publishes `input:key`, and scores go out for whichever
 * mini-app wants them.
 */
export function App({ host }: MiniAppProps) {
  const page = useWebview<SnakeMessage>({
    // The game is untouched, so both the keyboard bridge and the scoring are injected.
    scripts: [KEYBOARD_BRIDGE_SCRIPT, SNAKE_ADAPTER_SCRIPT],
    // Out: the live score is shared state; a finished game is an event.
    onMessage: (message) => {
      if (message.type === 'score') {
        host.state.set('game:score', message.score);
      } else if (message.type === 'over') {
        host.events.emit('game:over', { game: GAME_ID, score: message.score });
      }
    },
  });

  // In: key presses from the event bus become keyboard events in the page.
  useHostEvent(host, 'input:key', (payload) => {
    const { key, phase } = (payload ?? {}) as { key?: string; phase?: KeyPhase };
    if (key) {
      page.run(keyPressScript(key, phase));
    }
  });

  return (
    <view className="Game">
      <webview
        ref={page.ref}
        className="Game__view"
        html={snakeHtml}
        bindload={page.bindload}
        bindmessage={page.bindmessage}
      />
    </view>
  );
}
