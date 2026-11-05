const store: Record<string, string> = { 'gloups.accessToken': 'stale', 'gloups.refreshToken': 'r1' };
let rotations = 0;

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    return store[key] ?? null;
  }),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    store[key] = value;
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    delete store[key];
  }),
}));

jest.mock('expo-constants', () => ({ default: { expoConfig: { extra: { apiUrl: 'http://api' } } } }));

import { apiFetch } from './client';

/**
 * The server treats a refresh token as single use, so a burst of requests
 * meeting an expired access token must rotate once between them.
 */
describe('renewing an expired session under concurrency', () => {
  beforeEach(() => {
    rotations = 0;
    store['gloups.accessToken'] = 'stale';
    store['gloups.refreshToken'] = 'r1';

    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url.endsWith('/auth/refresh')) {
        rotations += 1;
        const sent = JSON.parse(String(init?.body)) as { refreshToken: string };
        // A token already spent is refused, as the server refuses it.
        if (sent.refreshToken !== 'r1') {
          return new Response('', { status: 401 });
        }
        return Response.json({ accessToken: 'fresh', refreshToken: 'r2' });
      }

      const token = (init?.headers as Record<string, string>).authorization;
      if (token !== 'Bearer fresh') return new Response('', { status: 401 });
      return Response.json({ ok: true });
    }) as unknown as typeof fetch;
  });

  it('rotates once for a burst of calls', async () => {
    const answers = await Promise.all([
      apiFetch<{ ok: boolean }>('/days/2026-09-13'),
      apiFetch<{ ok: boolean }>('/me'),
      apiFetch<{ ok: boolean }>('/shopping'),
      apiFetch<{ ok: boolean }>('/days'),
    ]);

    expect(answers.every((answer) => answer.ok)).toBe(true);
    expect(rotations).toBe(1);
    expect(store['gloups.refreshToken']).toBe('r2');
  });
});
