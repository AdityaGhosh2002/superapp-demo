import { useEffect, useState } from '@lynx-js/react';
import type { HostApi, MiniAppProps } from 'lynx-superapp';
import { isPermissionError } from 'lynx-superapp/miniapp';

import './App.css';

/** Set at build time; see lynx.config.ts. */
declare const __PROMO_BROKEN__: boolean;

/** Asks the shell who is signed in. Null if the shell refuses. */
function askForName(host: Pick<HostApi, 'user'>): string | null {
  try {
    return host.user()?.name ?? null;
  } catch (error) {
    if (!isPermissionError(error)) {
      throw error;
    }
    return null;
  }
}

/**
 * A stand-in for a third-party mini-app the shell does not fully trust. It is
 * registered with no permissions, so its attempt to personalise itself is
 * refused, while opening a page still works, since navigation needs none.
 */
export function App({ host }: MiniAppProps) {
  // Asked once, when the banner first appears.
  const [name] = useState(() => askForName(host));
  if (__PROMO_BROKEN__) {
    throw new Error('This promo release is broken on purpose (PROMO_BROKEN=1).');
  }
  // Up and showing: the shell can count this release as known good now
  // instead of after its health window. Shells before lynx-superapp 0.6
  // have no ready(), hence the ?.
  useEffect(() => {
    host.ready?.();
  }, []);

  return (
    <view className="Promo" bindtap={() => host.open('arcade', { game: 'dodge' })}>
      <text className="Promo__label">Sponsored</text>
      <text className="Promo__title">
        {name ? `${name}, try Dodge` : 'Try Dodge'}
      </text>
      <text className="Promo__note">
        {name
          ? 'Personalised with your sign-in details.'
          : 'This banner asked who you are. The shell said no.'}
      </text>
    </view>
  );
}
