import { useEffect, useState } from '@lynx-js/react';

/**
 * Saved data the app had to clear because it could not be decrypted: the
 * Keystore key is gone or the file was damaged. The encrypted stores report
 * here (their `onReset`), and the home screen tells the user once.
 *
 * Resets can happen before the screen subscribes (the saved mini-app list
 * is read at start-up), so they are kept until dismissed.
 */
const resets: string[] = [];
const listeners = new Set<(all: string[]) => void>();

export function reportDataReset(what: string): void {
  if (!resets.includes(what)) {
    resets.push(what);
  }
  console.warn(`[shell] could not decrypt ${what}; it was cleared`);
  for (const listener of listeners) {
    listener([...resets]);
  }
}

/** What was cleared, and a function that dismisses the notice. */
export function useDataResets(): [string[], () => void] {
  const [current, setCurrent] = useState<string[]>(() => [...resets]);
  useEffect(() => {
    listeners.add(setCurrent);
    setCurrent([...resets]);
    return () => {
      listeners.delete(setCurrent);
    };
  }, []);
  const dismiss = () => {
    resets.length = 0;
    for (const listener of listeners) {
      listener([]);
    }
  };
  return [current, dismiss];
}
