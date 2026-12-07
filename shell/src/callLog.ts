import { useSyncExternalStore } from '@lynx-js/react';
import { traceHostCalls } from '@superapp/framework/host';
import type { HostCall } from '@superapp/framework/host';

const MAX_CALLS = 60;

export interface LoggedCall extends HostCall {
  /** Unique, increasing: the order the calls finished in. */
  id: number;
}

let calls: LoggedCall[] = [];
let lastId = 0;
let notifying = false;
const listeners = new Set<() => void>();

/**
 * A decorator around every host: records each call a mini-app makes on the
 * shell, and whether the permission guard refused it. Passed to
 * `SuperAppProvider` as one of its `decorators`.
 */
export const recordHostCalls = traceHostCalls((call) => {
  calls = [{ ...call, id: ++lastId }, ...calls].slice(0, MAX_CALLS);
  // Calls can happen while a component is rendering, so tell the inspector
  // afterwards, and once for a burst of calls.
  if (!notifying) {
    notifying = true;
    void Promise.resolve().then(() => {
      notifying = false;
      for (const listener of listeners) {
        listener();
      }
    });
  }
});

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The most recent host calls, newest first. */
export function useCallLog(): LoggedCall[] {
  return useSyncExternalStore(subscribe, () => calls);
}
