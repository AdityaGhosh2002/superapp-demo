import type { MiniAppManifest } from '@superapp/framework';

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
  return (
    <view className="Remote__state">
      <text className="Remote__title">{app.name} could not be loaded</text>
      <text className="Remote__hint">
        Check that its bundle server is running.
      </text>
      <view className="Remote__retry" bindtap={retry}>
        <text className="Remote__retryText">Try again</text>
      </view>
    </view>
  );
}
