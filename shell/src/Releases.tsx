import { useSuperApp } from 'lynx-superapp/host';
import type { Resolution, TelemetryRecord } from 'lynx-superapp/host';

import { useTelemetry } from './telemetry.js';

/** One line per mini-app: what the registry lists and what this shell runs. */
function describe({ listed, app, unavailable, fellBack }: Resolution): string {
  if (unavailable) {
    const needs = unavailable.needs ? ` (needs ${unavailable.needs})` : '';
    return `${listed.version}: not shown, ${unavailable.reason}${needs}`;
  }
  if (fellBack) {
    return `${listed.version} listed, running ${app.version} (${fellBack})`;
  }
  return listed.status === 'deprecated' ? `${app.version}, deprecated` : app.version;
}

/** A telemetry record in a few words, without the context every one carries. */
function summary(record: TelemetryRecord): string {
  const { type, context: _context, ...rest } = record;
  const parts: string[] = [];
  for (const [key, value] of Object.entries(rest)) {
    if (key === 'integrity' || value === undefined) {
      continue;
    }
    parts.push(`${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`);
  }
  return `${type} ${parts.join(' ')}`;
}

/**
 * A screen of the shell itself: which shell and registry this is, which
 * release of each mini-app runs and why, and the latest telemetry. The
 * answer to "which versions were running when this failed?".
 */
export function Releases({ onClose }: { onClose: () => void }) {
  const { shellVersion, registrySequence, registryFrom, resolutions } = useSuperApp();
  const records = useTelemetry();
  const host = useSuperApp().host;

  return (
    <view className="Page">
      <view className="Page__bar">
        <view className="Page__back" bindtap={onClose}>
          <text className="Page__backText">Back</text>
        </view>
        <text className="Page__title">Releases</text>
      </view>
      <scroll-view className="Log" scroll-orientation="vertical">
        <text className="Log__summary">
          {`Shell ${shellVersion ?? '?'}, host API ${host.apiVersion}. Registry list ${registrySequence ?? 'unsigned'}${registryFrom === 'cache' ? ' (saved copy)' : ''}.`}
        </text>
        {resolutions.map((resolution) => (
          <view key={resolution.listed.id} className="Log__row">
            <view className="Log__dot" style={{ backgroundColor: resolution.listed.color || '#8b93a1' }} />
            <text className="Log__caller">{resolution.listed.id}</text>
            <text className={resolution.unavailable ? 'Log__denied' : 'Log__method'}>
              {describe(resolution)}
            </text>
          </view>
        ))}
        <text className="Log__summary Log__section">Latest events, newest first</text>
        {[...records].reverse().slice(0, 40).map((record, index) => (
          <view key={`${record.context.time}-${index}`} className="Log__row">
            <text className="Log__method">{summary(record)}</text>
          </view>
        ))}
      </scroll-view>
    </view>
  );
}
