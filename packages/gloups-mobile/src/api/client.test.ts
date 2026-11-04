jest.mock('./session', () => ({
  getOrCreateInstallationId: jest.fn(async () => 'install-1'),
  readAccessToken: jest.fn(async () => 'token-1'),
  readTokens: jest.fn(async () => ({ access: 'token-1', refresh: null })),
  writeTokens: jest.fn(async () => undefined),
}));

import { apiFetch } from './client';

const originalFetch = globalThis.fetch;

function reply(status: number, body?: string): void {
  globalThis.fetch = jest.fn(async () => ({
    ok: status < 400,
    status,
    text: async () => body ?? '',
    json: async () => JSON.parse(body ?? ''),
  })) as unknown as typeof fetch;
}

describe('apiFetch', () => {
  afterAll(() => {
    globalThis.fetch = originalFetch;
  });

  it('accepts a 204 with no body rather than choking on it', async () => {
    reply(204);
    await expect(apiFetch('/meals/m1', { method: 'DELETE' })).resolves.toBeUndefined();
  });

  it('accepts a 200 whose body happens to be empty', async () => {
    reply(200, '');
    await expect(apiFetch('/whatever')).resolves.toBeUndefined();
  });

  it('parses a normal answer', async () => {
    reply(200, '{"ok":true}');
    await expect(apiFetch('/whatever')).resolves.toEqual({ ok: true });
  });

  it('reports the status of a refusal', async () => {
    reply(403, '{"code":"quota_exhausted"}');
    await expect(apiFetch('/whatever')).rejects.toThrow('api_error_403');
  });

  it('tells a network failure apart from a refusal', async () => {
    globalThis.fetch = jest.fn(async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;

    await expect(apiFetch('/whatever')).rejects.toThrow('network_error');
  });
});
