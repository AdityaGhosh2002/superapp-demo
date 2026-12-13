import type { MiniAppManifest } from 'lynx-superapp';
import { useSuperApp } from 'lynx-superapp/host';
import type { Unavailable } from 'lynx-superapp/host';

/** What this shell shows while any mini-app loads. */
export function renderLoading(app: MiniAppManifest) {
  return (
    <view className="Remote__state">
      <text className="Remote__hint">Loading {app.name}…</text>
    </view>
  );
}

/**
 * What this shell shows instead of a mini-app none of whose releases can
 * run here. The registry or the shell decided; the user can only wait,
 * update the app, or (for one that keeps failing) try once more.
 */
export function renderUnavailable(app: MiniAppManifest, unavailable: Unavailable, retry?: () => void) {
  const [title, hint] = {
    disabled: [`${app.name} is switched off for now`, 'It will be back soon.'],
    revoked: [`${app.name} has been withdrawn`, 'It is no longer available.'],
    shell: [`${app.name} needs a newer version of this app`, 'Update the app to use it.'],
    'host-api': [`${app.name} needs a newer version of this app`, 'Update the app to use it.'],
    failing: [`${app.name} keeps failing to start`, 'It was stopped so the rest of the app keeps working.'],
  }[unavailable.reason];
  return (
    <view className="Remote__state">
      {/* One label for screen readers. */}
      <view accessibility-element accessibility-label={`${title}. ${hint}`}>
        <text className="Remote__title">{title}</text>
        <text className="Remote__hint">{hint}</text>
      </view>
      {retry && (
        <view className="Remote__retry" bindtap={retry}>
          <text className="Remote__retryText">Try again</text>
        </view>
      )}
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
