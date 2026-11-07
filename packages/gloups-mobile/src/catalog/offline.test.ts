jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: '/tmp/',
  deleteAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  multiGet: jest.fn(async () => [
    ['gloups.catalog.version', '2026-09-10T18:07:22.651Z'],
    ['gloups.catalog.products', '869803'],
  ]),
  multiRemove: jest.fn(async () => undefined),
}));
jest.mock('@/api/client', () => ({
  apiFetch: jest.fn(),
  authHeaders: jest.fn(async () => ({})),
  streamPath: (path: string) => `http://api${path}`,
}));

import * as SQLite from 'expo-sqlite';
import { applyDelta, lookupOffline, removeCatalog, searchOffline } from './offline';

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

describe('lookupOffline', () => {
  const row = {
    barcode: '3017620422003',
    name: 'Jambon cuit',
    brand: null,
    kcal: 110,
    protein: 20,
    carb: 1,
    fat: 3,
    fiber: null,
    sugars: 1,
    satfat: 1,
    salt: 1.8,
    grade: 'd',
    nova: 4,
    additives: 'e250,e301,e999',
    allergens: null,
    organic: 0,
    serving: null,
    package: null,
    image: null,
  };

  function database(verdicts: () => Promise<unknown[]>) {
    return {
      getFirstAsync: jest.fn(async () => row),
      getAllAsync: jest.fn(verdicts),
      closeAsync: jest.fn(async () => undefined),
    };
  }

  async function freshLookup(db: ReturnType<typeof database>) {
    // Removing the file closes the database, so each test opens its own.
    await removeCatalog();
    mockedOpen.mockReset().mockResolvedValue(db);
    return lookupOffline(row.barcode);
  }

  it('shows the EFSA verdicts the file carries, and scores with them', async () => {
    const db = database(async () => [
      { code: 'e250', name: 'Sodium nitrite', risk: 'high', adi: null, source_url: 'https://efsa.example/e250' },
      { code: 'e301', name: 'Sodium ascorbate', risk: 'none', adi: null, source_url: null },
    ]);

    const product = await freshLookup(db);

    expect(product?.additiveFacts.map(({ code, risk }) => [code, risk])).toEqual([
      ['e250', 'high'],
      ['e301', 'none'],
      // Missing from the taxonomy: no verdict, never "safe".
      ['e999', 'unknown'],
    ]);
    expect(product?.additiveFacts[0]?.sourceUrl).toBe('https://efsa.example/e250');
    // A high-risk additive takes every additive point away.
    expect(product?.score?.additives).toBe(0);
  });

  it('marks every additive unread in a file built before the verdicts travelled', async () => {
    const db = database(async () => {
      throw new Error('no such table: additives');
    });

    const product = await freshLookup(db);

    expect(product?.additiveFacts.every(({ risk }) => risk === 'unread')).toBe(true);
    expect(product?.score?.additives).toBeGreaterThan(0);
  });

  it('reads the verdicts once per open file', async () => {
    const db = database(async () => []);
    await freshLookup(db);
    await lookupOffline(row.barcode);

    expect(db.getAllAsync).toHaveBeenCalledTimes(1);
  });
});
