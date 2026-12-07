import { useSuperApp } from '@superapp/framework/host';

import { useCallLog } from './callLog.js';
import type { LoggedCall } from './callLog.js';

/** The calls that go to the database engine. */
const TIMED = new Set(['sql.query', 'sql.run', 'sql.batch']);

/** Shows a call's first argument when it is text, such as a topic, a key or SQL. */
function describe(call: LoggedCall): string {
  const first = call.args[0];
  if (typeof first !== 'string') {
    return '';
  }
  if (call.method.startsWith('sql.')) {
    const sql = first.replace(/\s+/g, ' ').trim();
    return ` ${sql.length > 46 ? `${sql.slice(0, 46)}…` : sql}`;
  }
  return first.length <= 28 ? ` "${first}"` : '';
}

/**
 * A screen of the shell itself, not a mini-app: every call the mini-apps have
 * made on their hosts, newest first, with the refused ones marked.
 */
export function Inspector({ onClose }: { onClose: () => void }) {
  const calls = useCallLog();
  const { miniapps } = useSuperApp();
  const colorOf = (caller: string) =>
    miniapps.find((app) => app.id === caller)?.color ?? '#8b93a1';

  const denied = calls.filter((call) => call.denied).length;

  return (
    <view className="Page">
      <view className="Page__bar">
        <view className="Page__back" bindtap={onClose}>
          <text className="Page__backText">Back</text>
        </view>
        <text className="Page__title">Host calls</text>
      </view>
      <scroll-view className="Log" scroll-orientation="vertical">
        <text className="Log__summary">
          Last {calls.length} calls from mini-apps to the shell, newest first.
          {denied > 0 ? ` ${denied} refused for lack of a permission.` : ''}
        </text>
        {calls.map((call) => (
          <view key={call.id} className="Log__row">
            <view className="Log__dot" style={{ backgroundColor: colorOf(call.caller) }} />
            <text className="Log__caller">{call.caller}</text>
            <text className="Log__method">
              {call.method}
              {describe(call)}
            </text>
            {/* Database calls show how long they took, start to finish. */}
            {TIMED.has(call.method) && !call.denied && (
              <text className="Log__time">{call.duration} ms</text>
            )}
            {call.denied && <text className="Log__denied">Refused</text>}
          </view>
        ))}
      </scroll-view>
    </view>
  );
}
