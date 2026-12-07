import type { StorageAdapter } from '@superapp/framework/host';

/**
 * Keeps mini-app storage on the registry server instead of in memory, so data
 * survives closing the app. Passed to `SuperAppProvider` as its `storage`.
 *
 * If the server cannot be reached, reads come back empty and writes are
 * dropped: a mini-app should keep working without its saved data.
 */
export class ServerStorage implements StorageAdapter {
  private readonly endpoint: string;

  constructor(endpoint: string) {
    this.endpoint = endpoint;
  }

  async get(key: string): Promise<string | null> {
    try {
      const response = await fetch(this.url(key));
      if (!response.ok) {
        throw new Error(`status ${response.status}`);
      }
      const body = (await response.json()) as { value: string | null };
      return body.value;
    } catch (error) {
      console.warn(`[storage] could not read "${key}":`, error);
      return null;
    }
  }

  set(key: string, value: string): Promise<void> {
    return this.write(key, value);
  }

  remove(key: string): Promise<void> {
    return this.write(key, null);
  }

  private async write(key: string, value: string | null): Promise<void> {
    try {
      const response = await fetch(this.url(key), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value }),
      });
      if (!response.ok) {
        throw new Error(`status ${response.status}`);
      }
    } catch (error) {
      console.warn(`[storage] could not save "${key}":`, error);
    }
  }

  private url(key: string): string {
    return `${this.endpoint}?key=${encodeURIComponent(key)}`;
  }
}
