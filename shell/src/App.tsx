import { useState } from '@lynx-js/react';
import { MiniAppView, useSuperApp } from 'lynx-superapp/host';
import type { RegistryErrorCode } from 'lynx-superapp/host';

import './App.css';
import { Inspector } from './Inspector.js';
import { Releases } from './Releases.js';
import { useDataResets } from './dataResets.js';

/**
 * The shell knows no mini-app by name. The home screen is whatever the
 * registry tags `home`; everything else is opened by the mini-apps themselves.
 */
export function App() {
  const {
    status,
    error,
    errorCode,
    registryUrl,
    reload,
    widgets,
    host,
    route,
    toast,
    user,
    online,
    registryFrom,
    registryFetchedAt,
  } = useSuperApp();
  const [inspecting, setInspecting] = useState(false);
  const [showingReleases, setShowingReleases] = useState(false);
  const [resets, dismissResets] = useDataResets();

  const home = widgets.filter((app) => app.tags?.includes('home'));

  return (
    <view className="Shell">
      <scroll-view className="Home" scroll-orientation="vertical">
        <view className="Home__header">
          <text className="Home__title">
            {user ? `Hi, ${user.name}` : 'Super App'}
          </text>
          <view className="Pill" bindtap={() => setInspecting(true)}>
            <text className="Pill__text">Host calls</text>
          </view>
          <view className="Pill" bindtap={() => setShowingReleases(true)}>
            <text className="Pill__text">Releases</text>
          </view>
        </view>

        {!online && status === 'ready' && (
          <view className="Offline">
            <text className="Offline__title">You are offline</text>
            <text className="Offline__body">
              {registryFrom === 'cache' && registryFetchedAt
                ? `Showing mini-apps as of ${formatTime(registryFetchedAt)}. `
                : ''}
              Everything updates when the connection is back.
            </text>
          </view>
        )}

        {resets.length > 0 && (
          <view className="Notice">
            <text className="Notice__title">Some saved data was cleared</text>
            <text className="Notice__body">
              {`This device could no longer read ${resets.join(', ')}, so it started fresh. This happens if the app's key was lost or the data was damaged.`}
            </text>
            <view className="Button" bindtap={dismissResets}>
              <text className="Button__text">OK</text>
            </view>
          </view>
        )}

        {status === 'loading' && (
          <text className="Home__note">Loading mini-apps…</text>
        )}

        {status === 'error' && (
          <view className="Notice">
            <text className="Notice__title">{noticeTitle(errorCode)}</text>
            <text className="Notice__body">{noticeBody(errorCode)}</text>
            {/* Raw details name internal hosts: development builds only. */}
            {process.env.NODE_ENV !== 'production' && (
              <text className="Notice__body">{`${registryUrl}\n${error ?? ''}`}</text>
            )}
            <view className="Button" bindtap={reload}>
              <text className="Button__text">Try again</text>
            </view>
          </view>
        )}

        {/* Embedded mini-apps, in registry order. */}
        {home.map((app) => (
          <view key={app.id} className="Widget">
            <MiniAppView app={app} mode="embedded" />
          </view>
        ))}
      </scroll-view>

      {/* Route mini-apps: a page over the home screen, which stays mounted. */}
      {route && (
        <view className="Page">
          <view className="Page__bar">
            <view className="Page__back" bindtap={host.back}>
              <text className="Page__backText">Back</text>
            </view>
            <text className="Page__title">{route.app?.name ?? route.id}</text>
          </view>
          <view className="Page__body">
            {route.app ? (
              <MiniAppView
                key={route.key}
                app={route.app}
                mode="route"
                params={route.params}
              />
            ) : (
              <view className="Remote__state">
                <text className="Remote__title">
                  No mini-app named "{route.id}" can be opened as a page
                </text>
              </view>
            )}
          </view>
        </view>
      )}

      {inspecting && <Inspector onClose={() => setInspecting(false)} />}
      {showingReleases && <Releases onClose={() => setShowingReleases(false)} />}

      {/* Requested by a mini-app through host.toast; the shell owns the look. */}
      {toast && (
        <view className="Toast">
          <text className="Toast__text">{toast.message}</text>
        </view>
      )}
    </view>
  );
}

/** What to tell the user, chosen from the kind of failure, never the raw error. */
function noticeTitle(code: RegistryErrorCode | undefined): string {
  switch (code) {
    case 'invalid':
    case 'too-large':
      return 'The mini-app list could not be used';
    case 'http':
      return 'The mini-app service is having a problem';
    case 'timeout':
      return 'The mini-app service is slow to answer';
    default:
      return 'You are offline';
  }
}

function noticeBody(code: RegistryErrorCode | undefined): string {
  return code === 'invalid' || code === 'too-large'
    ? 'This needs a fix on the server. Retrying automatically.'
    : 'Open the app once while online to use it offline. Retrying automatically.';
}

function formatTime(time: number): string {
  const date = new Date(time);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
