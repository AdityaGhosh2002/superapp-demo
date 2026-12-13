import { useSyncExternalStore } from '@lynx-js/react';
import { TelemetryBuffer, consoleTelemetry } from 'lynx-superapp/host';
import type { Telemetry, TelemetryRecord } from 'lynx-superapp/host';

/**
 * Where the shell's telemetry goes: the last 100 events in memory, for the
 * Releases screen, and one line each in the log (Logcat on Android), where
 * a real app would send them to its analytics instead.
 */
export const telemetryLog = new TelemetryBuffer(100);
export const telemetry: Telemetry[] = [telemetryLog, consoleTelemetry];

let snapshot: readonly TelemetryRecord[] = [];
let notifying = false;
const listeners = new Set<() => void>();

// Events can arrive while a component renders: tell the screen afterwards,
// once for a burst.
telemetryLog.subscribe(() => {
  if (notifying) {
    return;
  }
  notifying = true;
  void Promise.resolve().then(() => {
    notifying = false;
    snapshot = telemetryLog.list();
    for (const listener of listeners) {
      listener();
    }
  });
});

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The recent telemetry records, oldest first. */
export function useTelemetry(): readonly TelemetryRecord[] {
  return useSyncExternalStore(subscribe, () => snapshot);
}
