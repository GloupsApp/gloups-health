import { createOfflineCatalog } from "./offline-catalog";
import type {
  BindValue,
  CatalogDatabase,
  CatalogFiles,
  CatalogStorage,
  Delta,
  DownloadResult,
  OfflineManifest,
} from "./offline-catalog";

/** What the phone stored, read and written as AsyncStorage would. */
const stored = new Map<string, string>();

const storage: CatalogStorage = {
  getMany: (keys) =>
    Promise.resolve(
      Object.fromEntries(keys.map((key) => [key, stored.get(key) ?? null]))
    ),
  removeMany: (keys) => {
    for (const key of keys) {
      stored.delete(key);
    }

    return Promise.resolve();
  },
  setMany: (entries) => {
    for (const [key, value] of Object.entries(entries)) {
      stored.set(key, value);
    }

    return Promise.resolve();
  },
};

type Download = ReturnType<CatalogFiles["createDownloadResumable"]>;

const files = {
  createDownloadResumable: jest.fn<
    Download,
    Parameters<CatalogFiles["createDownloadResumable"]>
  >(() => ({ downloadAsync: () => Promise.resolve({ status: 200 }) })),
  deleteAsync: jest.fn<Promise<void>, Parameters<CatalogFiles["deleteAsync"]>>(
    () => Promise.resolve()
  ),
  documentDirectory: "/tmp/",
  makeDirectoryAsync: jest.fn(() => Promise.resolve()),
  moveAsync: jest.fn<Promise<void>, Parameters<CatalogFiles["moveAsync"]>>(() =>
    Promise.resolve()
  ),
} satisfies CatalogFiles;

const openDatabaseAsync = jest.fn<Promise<CatalogDatabase>, [string]>();
const fetchManifestAt = jest.fn<Promise<OfflineManifest>, [string]>();
const fetchDelta = jest.fn<Promise<Delta>, [string]>();

const newCatalog = () =>
  createOfflineCatalog({
    authHeaders: () => Promise.resolve({}),
    fetchDelta,
    fetchManifest: fetchManifestAt,
    files,
    openDatabaseAsync,
    // The test phone is set in France.
    phoneRegion: () => "FR",
    storage,
    streamPath: (path) => `http://api${path}`,
  });

// Each test gets its own catalogue, so no file another test opened or
// downloaded stays behind in it.
let {
  applyDelta,
  downloadCatalog,
  fetchManifest,
  lookupOffline,
  offlineState,
  removeCatalog,
  searchOffline,
  suggestedCountry,
} = newCatalog();

/** The verdict columns of the additives table. */
interface VerdictRow {
  adi: string | null;
  code: string;
  name: string;
  risk: string;
  source_url: string | null;
}

type FakeRows = typeof ham | VerdictRow[] | { found: number } | null;

/**
 * The rows a fake database answers with. SAFETY: each fake answers only the
 * query its test sends, with rows holding the columns that query selects.
 */
const rowsAs = <T>(rows: FakeRows): T => rows as T;

const noWrites = (): Promise<void> =>
  Promise.reject(new Error("This test writes nothing"));

/** A phone that downloaded the French catalogue before there was a choice of country. */
const holdingFrenchFromBefore = () => {
  stored.clear();
  stored.set("gloups.catalog.version", "2026-09-10T18:07:22.651Z");
  stored.set("gloups.catalog.products", "869803");
};

beforeEach(() => {
  // Only the calls: the fakes keep the answers they were made with.
  jest.clearAllMocks();
  holdingFrenchFromBefore();
  ({
    applyDelta,
    downloadCatalog,
    fetchManifest,
    lookupOffline,
    offlineState,
    removeCatalog,
    searchOffline,
    suggestedCountry,
  } = newCatalog());
});

const american = {
  bytes: 40 * 1024 * 1024,
  country: "us",
  delta: null,
  products: 812_000,
  version: "2026-11-06T04:00:00.000Z",
};

const emptyDatabase = (): CatalogDatabase => ({
  closeAsync: () => Promise.resolve(),
  getAllAsync: () => Promise.resolve([]),
  getFirstAsync: () => Promise.resolve(null),
  withExclusiveTransactionAsync: noWrites,
});

/** A file with or without the search index, which records each search sent. */
const searchDatabase = (indexed: boolean) => {
  const getAllAsync = jest.fn<Promise<never[]>, [string, ...BindValue[]]>(() =>
    Promise.resolve([])
  );

  const database: CatalogDatabase = {
    closeAsync: () => Promise.resolve(),
    getAllAsync,
    getFirstAsync: <T>() =>
      Promise.resolve(rowsAs<T | null>(indexed ? { found: 1 } : null)),
    withExclusiveTransactionAsync: noWrites,
  };

  return { database, getAllAsync };
};

const ham = {
  additives: "e250,e301,e999",
  allergens: null,
  barcode: "3017620422003",
  brand: null,
  carb: 1,
  fat: 3,
  fiber: null,
  grade: "d",
  image: null,
  kcal: 110,
  name: "Jambon cuit",
  nova: 4,
  organic: 0,
  package: null,
  protein: 20,
  salt: 1.8,
  satfat: 1,
  serving: null,
  sugars: 1,
};

/** A file holding the ham, whose additive verdicts are read with `verdicts`. */
const hamDatabase = (verdicts: () => Promise<VerdictRow[]>) => {
  const getAllAsync = jest.fn(verdicts);

  const database: CatalogDatabase = {
    closeAsync: () => Promise.resolve(),
    getAllAsync: async <T>() => rowsAs<T[]>(await getAllAsync()),
    getFirstAsync: <T>() => Promise.resolve(rowsAs<T | null>(ham)),
    withExclusiveTransactionAsync: noWrites,
  };

  return { database, getAllAsync };
};

describe("the country of the catalogue", () => {
  it("suggests the United States to a phone set there, and France to every other", () => {
    expect(suggestedCountry()).toBe("fr");
    expect(suggestedCountry("US")).toBe("us");
    expect(suggestedCountry("FR")).toBe("fr");
    expect(suggestedCountry("CA")).toBe("fr");
    expect(suggestedCountry(null)).toBe("fr");
  });

  it("keeps a catalogue downloaded before the choice as French, in the file it always had", async () => {
    await removeCatalog();
    holdingFrenchFromBefore();
    openDatabaseAsync.mockReset().mockResolvedValue(emptyDatabase());

    expect(await offlineState()).toEqual({
      country: "fr",
      products: 869_803,
      version: "2026-09-10T18:07:22.651Z",
    });
    await lookupOffline("3017620422003");
    expect(openDatabaseAsync).toHaveBeenCalledWith("catalog-fr.db");
    expect(files.createDownloadResumable).not.toHaveBeenCalled();
  });

  it("holds no country once the catalogue is removed", async () => {
    await removeCatalog();

    expect(await offlineState()).toEqual({
      country: null,
      products: 0,
      version: null,
    });
  });

  it("asks the server for the country wanted, and ignores one that answers another", async () => {
    fetchManifestAt
      .mockReset()
      .mockResolvedValueOnce(american)
      .mockResolvedValueOnce({ ...american, country: "fr" });

    await expect(fetchManifest("us")).resolves.toEqual(american);
    // A server from before the choice answers France whatever is asked.
    await expect(fetchManifest("us")).resolves.toBeNull();
    expect(fetchManifestAt).toHaveBeenCalledWith(
      "/catalog/offline/manifest?country=us"
    );
  });

  it("replaces the French catalogue with the American one only once it is whole", async () => {
    await removeCatalog();
    holdingFrenchFromBefore();
    files.deleteAsync.mockClear();
    files.moveAsync.mockClear();
    files.createDownloadResumable.mockClear();

    await expect(downloadCatalog(american, () => {})).resolves.toBe(true);

    expect(files.createDownloadResumable.mock.calls[0]?.[0]).toBe(
      "http://api/catalog/offline/catalog.sqlite?country=us"
    );
    expect(files.moveAsync).toHaveBeenCalledWith({
      from: "/tmp/SQLite/catalog.part",
      to: "/tmp/SQLite/catalog-us.db",
    });
    expect(files.deleteAsync).toHaveBeenLastCalledWith(
      "/tmp/SQLite/catalog-fr.db",
      { idempotent: true }
    );
    expect(await offlineState()).toEqual({
      country: "us",
      products: 812_000,
      version: american.version,
    });

    openDatabaseAsync.mockReset().mockResolvedValue(emptyDatabase());
    await lookupOffline("0041196910759");
    expect(openDatabaseAsync).toHaveBeenCalledWith("catalog-us.db");
  });

  it("keeps the French catalogue when the American one does not arrive", async () => {
    await removeCatalog();
    holdingFrenchFromBefore();
    files.createDownloadResumable.mockReturnValueOnce({
      // A paused or cancelled download resolves with nothing.
      downloadAsync: () =>
        Promise.resolve<DownloadResult | undefined>(undefined),
    });

    await expect(downloadCatalog(american, () => {})).resolves.toBe(false);

    const state = await offlineState();

    expect(state.country).toBe("fr");
  });

  it("keeps the French catalogue, and drops the file, when the server answers an error", async () => {
    await removeCatalog();
    holdingFrenchFromBefore();
    files.deleteAsync.mockClear();
    files.moveAsync.mockClear();
    files.createDownloadResumable.mockReturnValueOnce({
      downloadAsync: () =>
        Promise.resolve<DownloadResult | undefined>({ status: 503 }),
    });

    await expect(downloadCatalog(american, () => {})).resolves.toBe(false);

    expect(files.moveAsync).not.toHaveBeenCalled();
    expect(files.deleteAsync).toHaveBeenCalledWith("/tmp/SQLite/catalog.part", {
      idempotent: true,
    });
    expect((await offlineState()).country).toBe("fr");
  });

  it("applies no delta built for another country", async () => {
    fetchDelta.mockReset();

    await expect(
      applyDelta({
        ...american,
        delta: { bytes: 120, from: "2026-09-10T18:07:22.651Z" },
      })
    ).resolves.toBe(false);
    expect(fetchDelta).not.toHaveBeenCalled();
  });

  it("asks for the delta of the country held", async () => {
    fetchDelta.mockReset().mockRejectedValue(new Error("offline"));

    await applyDelta({
      bytes: 42_483_996,
      country: "fr",
      delta: { bytes: 120, from: "2026-09-10T18:07:22.651Z" },
      products: 869_803,
      version: "2026-09-13T13:15:46.049Z",
    });

    expect(fetchDelta).toHaveBeenCalledWith(
      "/catalog/offline/delta.json?country=fr"
    );
  });
});

/**
 * The server leaves the key out when there is nothing to send, and reading
 * through it threw: the update screen then sat at nought for ever.
 */
describe("applyDelta without a delta", () => {
  it("answers no when the manifest carries none", async () => {
    await expect(
      applyDelta({
        bytes: 42_483_996,
        country: "fr",
        products: 869_803,
        version: "2026-09-13T13:15:46.049Z",
      })
    ).resolves.toBe(false);
  });

  it("answers no when the delta starts from another build", async () => {
    await expect(
      applyDelta({
        bytes: 42_483_996,
        country: "fr",
        delta: { bytes: 120, from: "2026-08-01T00:00:00.000Z" },
        products: 869_803,
        version: "2026-09-13T13:15:46.049Z",
      })
    ).resolves.toBe(false);
  });
});

describe("searchOffline", () => {
  it("opens the file once for searches racing to it, and matches every word whatever its accents", async () => {
    const { database, getAllAsync } = searchDatabase(true);
    openDatabaseAsync.mockReset().mockResolvedValue(database);

    await Promise.all([
      searchOffline("pâte à tartiner"),
      searchOffline("pâte à tartiner"),
    ]);

    expect(openDatabaseAsync).toHaveBeenCalledTimes(1);

    const [sql, match] = getAllAsync.mock.calls[0] ?? [];

    expect(sql).toContain("products_fts match ?");
    expect(match).toBe('"pâte"* "tartiner"*');
  });
});

const freshLookup = async (database: CatalogDatabase) => {
  // Removing the file closes the database, so each test opens its own.
  await removeCatalog();
  holdingFrenchFromBefore();
  openDatabaseAsync.mockReset().mockResolvedValue(database);

  return lookupOffline(ham.barcode);
};

describe("lookupOffline", () => {
  it("shows the EFSA verdicts the file carries, and scores with them", async () => {
    const { database } = hamDatabase(() =>
      Promise.resolve([
        {
          adi: null,
          code: "e250",
          name: "Sodium nitrite",
          risk: "high",
          source_url: "https://efsa.example/e250",
        },
        {
          adi: null,
          code: "e301",
          name: "Sodium ascorbate",
          risk: "none",
          source_url: null,
        },
      ])
    );

    const product = await freshLookup(database);

    expect(
      product?.additiveFacts.map(({ code, risk }) => [code, risk])
    ).toEqual([
      ["e250", "high"],
      ["e301", "none"],
      // Missing from the taxonomy: no verdict, never "safe".
      ["e999", "unknown"],
    ]);
    expect(product?.additiveFacts[0]?.sourceUrl).toBe(
      "https://efsa.example/e250"
    );
    // A high-risk additive takes every additive point away.
    expect(product?.score?.additives).toBe(0);
  });

  it("marks every additive unread in a file built before the verdicts travelled", async () => {
    const { database } = hamDatabase(() =>
      Promise.reject(new Error("no such table: additives"))
    );

    const product = await freshLookup(database);

    expect(product?.additiveFacts.every(({ risk }) => risk === "unread")).toBe(
      true
    );
    expect(product?.score?.additives).toBeGreaterThan(0);
  });

  it("reads the verdicts once per open file", async () => {
    const { database, getAllAsync } = hamDatabase(() => Promise.resolve([]));
    await freshLookup(database);
    await lookupOffline(ham.barcode);

    expect(getAllAsync).toHaveBeenCalledTimes(1);
  });
});
