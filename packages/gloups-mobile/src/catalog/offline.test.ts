jest.mock("expo-file-system/legacy", () => ({
  createDownloadResumable: jest.fn(() => ({
    downloadAsync: jest.fn(async () => ({ status: 200 })),
  })),
  deleteAsync: jest.fn(async () => undefined),
  documentDirectory: "/tmp/",
  makeDirectoryAsync: jest.fn(async () => undefined),
  moveAsync: jest.fn(async () => undefined),
}));

jest.mock("expo-sqlite", () => ({ openDatabaseAsync: jest.fn() }));

/** What the phone stored, read and written as AsyncStorage would. */
const mockStorage = new Map<string, string>();

jest.mock("@react-native-async-storage/async-storage", () => ({
  getMany: jest.fn(async (keys: string[]) =>
    Object.fromEntries(keys.map((key) => [key, mockStorage.get(key) ?? null]))
  ),
  removeMany: jest.fn(async (keys: string[]) => {
    for (const key of keys) mockStorage.delete(key);
  }),
  setMany: jest.fn(async (entries: Record<string, string>) => {
    for (const [key, value] of Object.entries(entries))
      mockStorage.set(key, value);
  }),
}));

jest.mock("@/api/client", () => ({
  apiFetch: jest.fn(),
  authHeaders: jest.fn(async () => ({})),
  streamPath: (path: string) => `http://api${path}`,
}));

import * as FileSystem from "expo-file-system/legacy";
import * as SQLite from "expo-sqlite";

import { apiFetch } from "@/api/client";

import {
  applyDelta,
  downloadCatalog,
  fetchManifest,
  lookupOffline,
  offlineState,
  removeCatalog,
  searchOffline,
  suggestedCountry,
} from "./offline";

const mockedOpen = SQLite.openDatabaseAsync as jest.Mock;
const mockedFetch = apiFetch as jest.Mock;
const mockedDelete = FileSystem.deleteAsync as jest.Mock;
const mockedMove = FileSystem.moveAsync as jest.Mock;
const mockedDownload = FileSystem.createDownloadResumable as jest.Mock;

/** A phone that downloaded the French catalogue before there was a choice of country. */
function holdingFrenchFromBefore() {
  mockStorage.clear();
  mockStorage.set("gloups.catalog.version", "2026-09-10T18:07:22.651Z");
  mockStorage.set("gloups.catalog.products", "869803");
}

beforeEach(() => holdingFrenchFromBefore());

const american = {
  bytes: 40 * 1024 * 1024,
  country: "us",
  delta: null,
  products: 812000,
  version: "2026-11-06T04:00:00.000Z",
};

function emptyDatabase() {
  return {
    closeAsync: jest.fn(async () => undefined),
    getAllAsync: jest.fn(async () => []),
    getFirstAsync: jest.fn(async () => null),
  };
}

describe("the country of the catalogue", () => {
  it("suggests the United States to a phone set there, and France to every other", () => {
    // The test phone is set in France.
    expect(suggestedCountry()).toBe("fr");
    expect(suggestedCountry("US")).toBe("us");
    expect(suggestedCountry("FR")).toBe("fr");
    expect(suggestedCountry("CA")).toBe("fr");
    expect(suggestedCountry(null)).toBe("fr");
  });

  it("keeps a catalogue downloaded before the choice as French, in the file it always had", async () => {
    await removeCatalog();
    holdingFrenchFromBefore();
    mockedOpen.mockReset().mockResolvedValue(emptyDatabase());

    expect(await offlineState()).toEqual({
      country: "fr",
      products: 869803,
      version: "2026-09-10T18:07:22.651Z",
    });
    await lookupOffline("3017620422003");
    expect(mockedOpen).toHaveBeenCalledWith("catalog-fr.db");
    expect(mockedDownload).not.toHaveBeenCalled();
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
    mockedFetch
      .mockReset()
      .mockResolvedValueOnce(american)
      .mockResolvedValueOnce({ ...american, country: "fr" });

    await expect(fetchManifest("us")).resolves.toEqual(american);
    // A server from before the choice answers France whatever is asked.
    await expect(fetchManifest("us")).resolves.toBeNull();
    expect(mockedFetch).toHaveBeenCalledWith(
      "/catalog/offline/manifest?country=us"
    );
  });

  it("replaces the French catalogue with the American one only once it is whole", async () => {
    await removeCatalog();
    holdingFrenchFromBefore();
    mockedDelete.mockClear();
    mockedMove.mockClear();
    mockedDownload.mockClear();

    await expect(downloadCatalog(american, () => {})).resolves.toBe(true);

    expect(mockedDownload.mock.calls[0]?.[0]).toBe(
      "http://api/catalog/offline/catalog.sqlite?country=us"
    );
    expect(mockedMove).toHaveBeenCalledWith({
      from: "/tmp/SQLite/catalog.part",
      to: "/tmp/SQLite/catalog-us.db",
    });
    expect(mockedDelete).toHaveBeenLastCalledWith("/tmp/SQLite/catalog-fr.db", {
      idempotent: true,
    });
    expect(await offlineState()).toEqual({
      country: "us",
      products: 812000,
      version: american.version,
    });

    mockedOpen.mockReset().mockResolvedValue(emptyDatabase());
    await lookupOffline("0041196910759");
    expect(mockedOpen).toHaveBeenCalledWith("catalog-us.db");
  });

  it("keeps the French catalogue when the American one does not arrive", async () => {
    await removeCatalog();
    holdingFrenchFromBefore();
    mockedDownload.mockReturnValueOnce({
      downloadAsync: jest.fn(async () => {}),
    });

    await expect(downloadCatalog(american, () => {})).resolves.toBe(false);

    expect((await offlineState()).country).toBe("fr");
  });

  it("applies no delta built for another country", async () => {
    mockedFetch.mockReset();

    await expect(
      applyDelta({
        ...american,
        delta: { bytes: 120, from: "2026-09-10T18:07:22.651Z" },
      })
    ).resolves.toBe(false);
    expect(mockedFetch).not.toHaveBeenCalled();
  });

  it("asks for the delta of the country held", async () => {
    mockedFetch.mockReset().mockRejectedValue(new Error("offline"));

    await applyDelta({
      bytes: 42483996,
      country: "fr",
      delta: { bytes: 120, from: "2026-09-10T18:07:22.651Z" },
      products: 869803,
      version: "2026-09-13T13:15:46.049Z",
    });

    expect(mockedFetch).toHaveBeenCalledWith(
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
        bytes: 42483996,
        country: "fr",
        products: 869803,
        version: "2026-09-13T13:15:46.049Z",
      })
    ).resolves.toBe(false);
  });

  it("answers no when the delta starts from another build", async () => {
    await expect(
      applyDelta({
        bytes: 42483996,
        country: "fr",
        delta: { bytes: 120, from: "2026-08-01T00:00:00.000Z" },
        products: 869803,
        version: "2026-09-13T13:15:46.049Z",
      })
    ).resolves.toBe(false);
  });
});

describe("searchOffline", () => {
  function database(indexed: boolean) {
    return {
      closeAsync: jest.fn(async () => undefined),
      getAllAsync: jest.fn(async () => []),
      getFirstAsync: jest.fn(async () => (indexed ? { found: 1 } : null)),
    };
  }

  it("opens the file once for searches racing to it, and matches every word whatever its accents", async () => {
    const db = database(true);
    mockedOpen.mockReset().mockResolvedValue(db);

    await Promise.all([
      searchOffline("pâte à tartiner"),
      searchOffline("pâte à tartiner"),
    ]);

    expect(mockedOpen).toHaveBeenCalledTimes(1);

    const [sql, match] = db.getAllAsync.mock.calls[0] as unknown as [
      string,
      string,
    ];

    expect(sql).toContain("products_fts match ?");
    expect(match).toBe('"pâte"* "tartiner"*');
  });
});

describe("lookupOffline", () => {
  const row = {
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

  function database(verdicts: () => Promise<unknown[]>) {
    return {
      closeAsync: jest.fn(async () => undefined),
      getAllAsync: jest.fn(verdicts),
      getFirstAsync: jest.fn(async () => row),
    };
  }

  async function freshLookup(db: ReturnType<typeof database>) {
    // Removing the file closes the database, so each test opens its own.
    await removeCatalog();
    holdingFrenchFromBefore();
    mockedOpen.mockReset().mockResolvedValue(db);

    return lookupOffline(row.barcode);
  }

  it("shows the EFSA verdicts the file carries, and scores with them", async () => {
    const db = database(async () => [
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
    ]);

    const product = await freshLookup(db);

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
    const db = database(async () => {
      throw new Error("no such table: additives");
    });

    const product = await freshLookup(db);

    expect(product?.additiveFacts.every(({ risk }) => risk === "unread")).toBe(
      true
    );
    expect(product?.score?.additives).toBeGreaterThan(0);
  });

  it("reads the verdicts once per open file", async () => {
    const db = database(async () => []);
    await freshLookup(db);
    await lookupOffline(row.barcode);

    expect(db.getAllAsync).toHaveBeenCalledTimes(1);
  });
});
