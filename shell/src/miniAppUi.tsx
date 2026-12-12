import type { MiniAppManifest } from 'lynx-superapp';
import { useSuperApp } from 'lynx-superapp/host';

/** What this shell shows while any mini-app loads. */
export function renderLoading(app: MiniAppManifest) {
  return (
    <view className="Remote__state">
      <text className="Remote__hint">Loading {app.name}…</text>
    </view>
  );
}

/** What this shell shows when any mini-app fails to load or crashes. */
export function renderError(app: MiniAppManifest, retry: () => void) {
  return <MiniAppError app={app} retry={retry} />;
}

function MiniAppError({ app, retry }: { app: MiniAppManifest; retry: () => void }) {
  const { online } = useSuperApp();
  return (
    <view className="Remote__state">
      <text className="Remote__title">
        {online ? `${app.name} could not be loaded` : `${app.name} is not available offline`}
      </text>
      <text className="Remote__hint">
        {online
          ? 'Check that its bundle server is running.'
          : 'It has not been opened on this phone yet. It loads when the connection is back.'}
      </text>
      <view className="Remote__retry" bindtap={retry}>
        <text className="Remote__retryText">Try again</text>
      </view>
    </view>
  );
}
