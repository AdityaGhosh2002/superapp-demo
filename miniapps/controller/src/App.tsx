import type { HostApi, MiniAppProps } from '@superapp/framework';

import './App.css';

interface PadKey {
  key: string;
  label: string;
}

const UP: PadKey = { key: 'ArrowUp', label: '▲' };
const LEFT: PadKey = { key: 'ArrowLeft', label: '◀' };
const DOWN: PadKey = { key: 'ArrowDown', label: '▼' };
const RIGHT: PadKey = { key: 'ArrowRight', label: '▶' };

function PadButton({
  pad,
  wide,
  host,
}: {
  pad: PadKey;
  wide?: boolean;
  host: Pick<HostApi, 'events'>;
}) {
  // Down and up are sent separately, so a game can tell a tap from a hold.
  const send = (phase: 'down' | 'up') => () =>
    host.events.emit('input:key', { key: pad.key, phase });

  return (
    <view
      className={wide ? 'Pad__key Pad__key--wide' : 'Pad__key'}
      bindtouchstart={send('down')}
      bindtouchend={send('up')}
      bindtouchcancel={send('up')}
    >
      <text className="Pad__label">{pad.label}</text>
    </view>
  );
}

/**
 * An on-screen keyboard for phones. It knows nothing about any game: it only
 * publishes `input:key` events, and whoever wants key presses subscribes.
 *
 * `params.layout` picks the keys: `horizontal` for left and right only,
 * anything else for all four arrows.
 */
export function App({ host, params }: MiniAppProps) {
  if (params?.layout === 'horizontal') {
    return (
      <view className="Pad">
        <view className="Pad__row">
          <PadButton pad={LEFT} wide host={host} />
          <PadButton pad={RIGHT} wide host={host} />
        </view>
      </view>
    );
  }

  return (
    <view className="Pad">
      <view className="Pad__row">
        <PadButton pad={UP} host={host} />
      </view>
      <view className="Pad__row">
        <PadButton pad={LEFT} host={host} />
        <PadButton pad={DOWN} host={host} />
        <PadButton pad={RIGHT} host={host} />
      </view>
    </view>
  );
}
