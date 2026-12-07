import type { MiniAppProps } from '@superapp/framework';
import { useHostEvent } from '@superapp/framework/miniapp';
import {
  KEYBOARD_BRIDGE_SCRIPT,
  keyPressScript,
  useWebview,
} from '@superapp/framework/webview';
import type { KeyPhase } from '@superapp/framework/webview';

import './App.css';
import dodgeHtml from './game/dodge.html?raw';

/** This mini-app's id in the registry, sent with its results. */
const GAME_ID = 'dodge';

type DodgeMessage =
  | { type: 'score'; score: number }
  | { type: 'over'; score: number };

/**
 * Runs Dodge, an HTML5 game written for this demo. Unlike Snake it reports its
 * own score, so only the keyboard bridge is injected. Keys must be held to
 * move, so both halves of each key press are forwarded.
 */
export function App({ host }: MiniAppProps) {
  const page = useWebview<DodgeMessage>({
    scripts: [KEYBOARD_BRIDGE_SCRIPT],
    onMessage: (message) => {
      if (message.type === 'score') {
        host.state.set('game:score', message.score);
      } else if (message.type === 'over') {
        host.events.emit('game:over', { game: GAME_ID, score: message.score });
      }
    },
  });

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
        html={dodgeHtml}
        bindload={page.bindload}
        bindmessage={page.bindmessage}
      />
    </view>
  );
}
