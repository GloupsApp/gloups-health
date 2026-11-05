jest.mock('expo-file-system/legacy', () => ({ documentDirectory: '/tmp/' }));
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  multiGet: jest.fn(async () => [
    ['gloups.catalog.version', '2026-09-10T18:07:22.651Z'],
    ['gloups.catalog.products', '869803'],
  ]),
}));
jest.mock('@/api/client', () => ({
  apiFetch: jest.fn(),
  authHeaders: jest.fn(async () => ({})),
  streamPath: (path: string) => `http://api${path}`,
}));

import * as SQLite from 'expo-sqlite';
import { applyDelta, searchOffline } from './offline';

const mockedOpen = SQLite.openDatabaseAsync as jest.Mock;

/**
 * The server leaves the key out when there is nothing to send, and reading
 * through it threw: the update screen then sat at nought for ever.
 */
describe('applyDelta without a delta', () => {
  it('answers no when the manifest carries none', async () => {
    await expect(
      applyDelta({ version: '2026-09-13T13:15:46.049Z', products: 869803, bytes: 42483996, country: 'fr' }),
    ).resolves.toBe(false);
  });

  it('answers no when the delta starts from another build', async () => {
    await expect(
      applyDelta({
        version: '2026-09-13T13:15:46.049Z',
        products: 869803,
        bytes: 42483996,
        country: 'fr',
        delta: { from: '2026-08-01T00:00:00.000Z', bytes: 120 },
      }),
    ).resolves.toBe(false);
  });
});

describe('searchOffline', () => {
  function database(indexed: boolean) {
    return {
      getFirstAsync: jest.fn(async () => (indexed ? { found: 1 } : null)),
      getAllAsync: jest.fn(async () => []),
      closeAsync: jest.fn(async () => undefined),
    };
  }

  it('opens the file once for searches racing to it, and matches every word whatever its accents', async () => {
    const db = database(true);
    mockedOpen.mockReset().mockResolvedValue(db);

    await Promise.all([searchOffline('pâte à tartiner'), searchOffline('pâte à tartiner')]);

    expect(mockedOpen).toHaveBeenCalledTimes(1);
    const [sql, match] = db.getAllAsync.mock.calls[0] as unknown as [string, string];
    expect(sql).toContain('products_fts match ?');
    expect(match).toBe('"pâte"* "tartiner"*');
  });
});
