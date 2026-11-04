const store: Record<string, string> = {};

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => store[key] ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    store[key] = value;
  }),
}));

import * as SecureStore from 'expo-secure-store';
import { getOrCreateInstallationId, readAccessToken, readTokens, writeTokens } from './session';

describe('getOrCreateInstallationId', () => {
  it('creates an identifier once and reuses it', async () => {
    const first = await getOrCreateInstallationId();
    const second = await getOrCreateInstallationId();

    expect(first).toHaveLength(32);
    expect(second).toBe(first);
  });
});

describe('tokens', () => {
  it('reads back what it wrote', async () => {
    await writeTokens('access-1', 'refresh-1');
    await expect(readTokens()).resolves.toEqual({ access: 'access-1', refresh: 'refresh-1' });
  });
});

describe('the access token', () => {
  it('is served from memory once known, without a keychain read per request', async () => {
    await writeTokens('access-2', 'refresh-2');
    const reads = (SecureStore.getItemAsync as jest.Mock).mock.calls.length;

    await readAccessToken();
    await readAccessToken();

    expect(await readAccessToken()).toBe('access-2');
    expect((SecureStore.getItemAsync as jest.Mock).mock.calls.length).toBe(reads);
  });
});
