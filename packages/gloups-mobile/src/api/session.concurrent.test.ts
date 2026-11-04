const store: Record<string, string> = {};
let reads = 0;

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => {
    reads += 1;
    // A real store answers on the next tick, which is where the race lives.
    await new Promise((resolve) => setTimeout(resolve, 5));
    return store[key] ?? null;
  }),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    store[key] = value;
  }),
}));

import { getOrCreateInstallationId } from './session';

describe('getOrCreateInstallationId under concurrency', () => {
  it('mints one identity even when several callers ask at once', async () => {
    const ids = await Promise.all([
      getOrCreateInstallationId(),
      getOrCreateInstallationId(),
      getOrCreateInstallationId(),
    ]);

    expect(new Set(ids).size).toBe(1);
    expect(reads).toBe(1);
  });

  it('reuses the stored identity afterwards', async () => {
    const first = await getOrCreateInstallationId();
    const second = await getOrCreateInstallationId();
    expect(second).toBe(first);
  });
});
