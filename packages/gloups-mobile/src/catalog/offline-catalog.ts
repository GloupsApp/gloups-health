import { assessNutrients, scoreProduct } from "@gloups/contracts";
import type { AdditiveRisk } from "@gloups/contracts";

import { inTurn } from "@/lib/in-turn";
import { sorted } from "@/lib/sorted";
import type { Product } from "@/store/product";

export interface OfflineManifest {
  version: string;
  products: number;
  bytes: number;
  /** The size once inflated, which is what lands on the disk. */
  plainBytes?: number;
  country: string;
  /** What changed since the build before, for a phone that holds that one. */
  delta?: { from: string; bytes: number } | null;
}

export interface Row {
  barcode: string;
  name: string;
  brand: string | null;
  kcal: number;
  protein: number | null;
  carb: number | null;
  fat: number | null;
  fiber: number | null;
  sugars: number | null;
  satfat: number | null;
  salt: number | null;
  grade: string | null;
  nova: number | null;
  additives: string | null;
  allergens: string | null;
  organic: number;
  serving: number | null;
  package: number | null;
  image: string | null;
}

export interface Delta {
  from: string;
  to: string;
  upserts: Row[];
  deleted: string[];
}

/** The countries a catalogue is built for. The phone holds one at a time. */
export const OFFLINE_COUNTRIES = ["fr", "us"] as const;

export type OfflineCountry = (typeof OFFLINE_COUNTRIES)[number];

export interface OfflineState {
  version: string | null;
  products: number;
  /** The country of the catalogue held, null when there is none. */
  country: OfflineCountry | null;
}

/** A value SQLite binds to a `?`. */
export type BindValue = string | number | null;

/** What SQLite says of a write: how many rows it changed. */
export interface WriteResult {
  changes: number;
}

export interface CatalogStatement {
  executeAsync: (...params: BindValue[]) => Promise<WriteResult>;
  finalizeAsync: () => Promise<void>;
}

export interface CatalogTransaction {
  prepareAsync: (source: string) => Promise<CatalogStatement>;
  runAsync: (source: string, ...params: BindValue[]) => Promise<WriteResult>;
}

/** The part of an expo-sqlite database the catalogue reads and writes. */
export interface CatalogDatabase {
  closeAsync: () => Promise<void>;
  getAllAsync: <T>(source: string, ...params: BindValue[]) => Promise<T[]>;
  getFirstAsync: <T>(
    source: string,
    ...params: BindValue[]
  ) => Promise<T | null>;
  withExclusiveTransactionAsync: (
    task: (transaction: CatalogTransaction) => Promise<void>
  ) => Promise<void>;
}

/** How far a download has gone, as expo-file-system reports it. */
export interface DownloadProgress {
  totalBytesWritten: number;
  totalBytesExpectedToWrite: number;
}

/** A finished download; undefined when it was paused or cancelled instead. */
export interface DownloadResult {
  status: number;
}

/** The part of expo-file-system's legacy API the catalogue uses. */
export interface CatalogFiles {
  documentDirectory: string | null;
  createDownloadResumable: (
    url: string,
    fileUri: string,
    options: { headers: Record<string, string> },
    callback: (progress: DownloadProgress) => void
  ) => { downloadAsync: () => Promise<DownloadResult | undefined> };
  deleteAsync: (
    fileUri: string,
    options: { idempotent: boolean }
  ) => Promise<void>;
  makeDirectoryAsync: (
    fileUri: string,
    options: { intermediates: boolean }
  ) => Promise<void>;
  moveAsync: (options: { from: string; to: string }) => Promise<void>;
}

/** The part of AsyncStorage the catalogue keeps its state in. */
export interface CatalogStorage {
  getMany: (keys: string[]) => Promise<Record<string, string | null>>;
  removeMany: (keys: string[]) => Promise<void>;
  setMany: (entries: Record<string, string>) => Promise<void>;
}

/** Everything the catalogue reaches outside itself, so a test can hand it fakes. */
export interface CatalogDependencies {
  /** The API's JSON at a path, such as the manifest. */
  fetchManifest: (path: string) => Promise<OfflineManifest>;
  fetchDelta: (path: string) => Promise<Delta>;
  authHeaders: () => Promise<Record<string, string>>;
  /** The full URL of a path, for a download the system makes itself. */
  streamPath: (path: string) => string;
  files: CatalogFiles;
  openDatabaseAsync: (name: string) => Promise<CatalogDatabase>;
  storage: CatalogStorage;
  /** The phone's region, such as "US"; null when it cannot say. */
  phoneRegion: () => string | null;
}

const VERSION_KEY = "gloups.catalog.version";
const PRODUCTS_KEY = "gloups.catalog.products";
const COUNTRY_KEY = "gloups.catalog.country";

/** France keeps the file it always had, so a phone holding it downloads nothing again. */
const databaseOf = (country: OfflineCountry): string => `catalog-${country}.db`;

const isOfflineCountry = (
  value: string | null | undefined
): value is OfflineCountry =>
  OFFLINE_COUNTRIES.some((country) => country === value);

/** The country held: none without a catalogue, French for one from before there was a choice. */
const heldCountry = (
  version: string | null,
  stored: string | null | undefined
): OfflineCountry | null => {
  if (version === null) {
    return null;
  }

  return isOfflineCountry(stored) ? stored : "fr";
};

const offlinePath = (path: string, country: OfflineCountry): string =>
  `/catalog/offline/${path}?country=${country}`;

interface Verdict {
  name: string;
  risk: AdditiveRisk;
  adi: string | null;
  sourceUrl: string | null;
}

type Verdicts = Map<string, Verdict>;

const RISKS: ReadonlySet<string> = new Set<AdditiveRisk>([
  "high",
  "moderate",
  "none",
  "unknown",
]);

const isRisk = (value: string): value is AdditiveRisk => RISKS.has(value);

/** What a fiche needs, so the scan count of a row is not read for nothing. */
const FICHE_COLUMNS = [
  "barcode",
  "name",
  "brand",
  "kcal",
  "protein",
  "carb",
  "fat",
  "fiber",
  "sugars",
  "satfat",
  "salt",
  "grade",
  "nova",
  "additives",
  "allergens",
  "organic",
  "serving",
  "package",
  "image",
] as const;

const SELECT_FICHE = FICHE_COLUMNS.map((column) => `p.${column}`).join(", ");

const portionsFor = (row: Row): { label: string; grams: number }[] => {
  const grams = [100, row.serving, row.package].filter(
    (value): value is number => value !== null && value > 0
  );

  return sorted(new Set(grams), (a, b) => a - b)
    .slice(0, 4)
    .map((value) => ({ grams: value, label: `${Math.round(value)} g` }));
};

const toProduct = (row: Row, known: Verdicts | null): Product => {
  const additives = row.additives === null ? [] : row.additives.split(",");
  // Read the way the API reads them: an additive the taxonomy lacks has no
  // verdict, which is "unknown", never "safe". A file built before the
  // verdicts travelled could not say, so there every additive is unread.
  const missing = known === null ? ("unread" as const) : ("unknown" as const);

  const facts = additives.map((code) => {
    const verdict = known?.get(code);

    return verdict
      ? { code, ...verdict }
      : {
          adi: null,
          code,
          name: code.toUpperCase(),
          risk: missing,
          sourceUrl: null,
        };
  });

  return {
    additiveFacts: facts,
    alcoholPer100: 0,
    allergens: row.allergens === null ? [] : row.allergens.split(","),
    barcode: row.barcode,
    brand: row.brand,
    carbPer100: row.carb ?? 0,
    fatPer100: row.fat ?? 0,
    fiberPer100: row.fiber ?? 0,
    imageUrl: row.image ?? null,
    ingredients: null,
    kcalPer100: row.kcal,
    name: row.name,
    novaGroup: row.nova,
    nutrients: assessNutrients({
      beverage: false,
      energyKcal: row.kcal,
      fat: row.fat,
      fiber: row.fiber,
      protein: row.protein,
      salt: row.salt,
      saturatedFat: row.satfat,
      sugars: row.sugars,
    }),
    nutriscoreGrade: row.grade,
    organic: row.organic === 1,
    portions: portionsFor(row),
    proteinPer100: row.protein ?? 0,
    saltPer100: row.salt,
    satFatPer100: row.satfat,
    score: scoreProduct({
      additives: facts.map(({ code, risk }) => ({ code, risk })),
      novaGroup: row.nova,
      nutriscoreGrade: row.grade,
      organic: row.organic === 1,
    }),
    sugarsPer100: row.sugars,
  };
};

/**
 * The whole percent written so far, or null while the size is unknown. The
 * file travels gzipped, so the system cannot say how large it will be once
 * written and reports -1. The build records that size for this.
 */
const percentWritten = (
  { totalBytesWritten, totalBytesExpectedToWrite }: DownloadProgress,
  plainBytes: number | undefined
): number | null => {
  const expected =
    totalBytesExpectedToWrite > 0
      ? totalBytesExpectedToWrite
      : (plainBytes ?? 0);

  return expected > 0
    ? Math.min(100, Math.floor((totalBytesWritten / expected) * 100))
    : null;
};

/**
 * One prefix query per word, cut exactly where the tokenizer cuts, so each
 * stays a single token: the index keeps no positions for phrases. A lone
 * letter beside other words would only slow the search down.
 */
const indexMatch = (query: string): string | null => {
  const words = query
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 0);

  const kept =
    words.length > 1 ? words.filter((word) => word.length > 1) : words;

  if (kept.length === 0) {
    return null;
  }

  return kept.map((word) => `"${word}"*`).join(" ");
};

/**
 * The catalogue a phone downloads to answer barcodes and searches with no
 * network, built on what it is given to reach files, storage and the API.
 */
export const createOfflineCatalog = ({
  authHeaders,
  fetchDelta,
  fetchManifest: fetchManifestAt,
  files,
  openDatabaseAsync,
  phoneRegion,
  storage,
  streamPath,
}: CatalogDependencies) => {
  /** The open database, shared by callers racing to open it. */
  let opening: Promise<CatalogDatabase | null> | null = null;

  /** Set while a new file replaces the old: opening then would recreate an empty one. */
  let swapping: Promise<void> | null = null;

  /** Whether the file holds the search index; files built before it only allow a scan. */
  let indexed: boolean | null = null;

  /**
   * The EFSA verdicts the file carries, read once per open file. Null for a file
   * built before they travelled with it.
   */
  let verdicts: Promise<Verdicts | null> | null = null;

  const directory = (): string => `${files.documentDirectory}SQLite/`;

  /**
   * The catalogue to offer first: the United States to a phone set there,
   * France to everyone else, as before there was a choice.
   */
  const suggestedCountry = (region = phoneRegion()): OfflineCountry =>
    region === "US" ? "us" : "fr";

  const offlineState = async (): Promise<OfflineState> => {
    const stored = await storage.getMany([
      VERSION_KEY,
      PRODUCTS_KEY,
      COUNTRY_KEY,
    ]);

    const version = stored[VERSION_KEY] ?? null;

    return {
      country: heldCountry(version, stored[COUNTRY_KEY]),
      products: Number(stored[PRODUCTS_KEY] ?? "0"),
      version,
    };
  };

  const close = async (): Promise<void> => {
    const opened = opening;
    opening = null;
    indexed = null;
    verdicts = null;

    try {
      const database = await opened;

      await database?.closeAsync();
    } catch {
      // Already closed, or never opened.
    }
  };

  const openHeld = async (): Promise<CatalogDatabase | null> => {
    if (swapping !== null) {
      try {
        await swapping;
      } catch {
        // The swap failed and left the old file: open that one.
      }
    }

    const { country } = await offlineState();

    if (country === null) {
      return null;
    }

    try {
      return await openDatabaseAsync(databaseOf(country));
    } catch {
      return null;
    }
  };

  const open = (): Promise<CatalogDatabase | null> => {
    opening ??= openHeld();
    // A failure is asked again next time: the file may be there by then.
    void opening.then((database) => {
      if (database === null) {
        opening = null;
      }

      return database;
    });

    return opening;
  };

  const verdictsOf = (database: CatalogDatabase): Promise<Verdicts | null> => {
    verdicts ??= database
      .getAllAsync<{
        code: string;
        name: string;
        risk: string;
        adi: string | null;
        source_url: string | null;
      }>("select code, name, risk, adi, source_url from additives")
      .then(
        (rows) =>
          new Map(
            rows.map((row) => [
              row.code,
              {
                adi: row.adi,
                name: row.name,
                // A value this build does not know claims nothing.
                risk: isRisk(row.risk) ? row.risk : "unknown",
                sourceUrl: row.source_url,
              },
            ])
          )
      )
      // No such table: the file predates the verdicts.
      .catch(() => null);

    return verdicts;
  };

  const fetchManifest = async (
    country: OfflineCountry
  ): Promise<OfflineManifest | null> => {
    try {
      const manifest = await fetchManifestAt(offlinePath("manifest", country));

      // A server from before the choice ignores the country and answers France.
      return manifest.country === country ? manifest : null;
    } catch {
      return null;
    }
  };

  /** Puts the downloaded file in place of the one held, whatever its country. */
  const swapIn = async (
    manifest: OfflineManifest,
    country: OfflineCountry,
    partial: string
  ): Promise<void> => {
    const held = await offlineState();

    await close();

    const target = `${directory()}${databaseOf(country)}`;

    await files.deleteAsync(target, { idempotent: true });
    await files.moveAsync({ from: partial, to: target });
    await storage.setMany({
      [COUNTRY_KEY]: country,
      [PRODUCTS_KEY]: String(manifest.products),
      [VERSION_KEY]: manifest.version,
    });

    // Only once the new one is in: a failed download leaves the old one working.
    if (held.country !== null && held.country !== country) {
      await files.deleteAsync(`${directory()}${databaseOf(held.country)}`, {
        idempotent: true,
      });
    }
  };

  /**
   * Downloads the catalogue and swaps it in only once it is whole: a half
   * written database that answers wrong is worse than no database at all. The
   * catalogue of another country is replaced, so the phone holds one at a time.
   */
  const downloadCatalog = async (
    manifest: OfflineManifest,
    /** Null while the size is unknown: a bar at nought reads as a failure. */
    onProgress: (fraction: number | null) => void
  ): Promise<boolean> => {
    const { country } = manifest;

    if (!isOfflineCountry(country)) {
      return false;
    }

    try {
      await files.makeDirectoryAsync(directory(), { intermediates: true });
    } catch {
      // Already there.
    }

    // The server sends it gzipped with Content-Encoding, so what lands here is
    // already a plain SQLite file: no inflate to write in JavaScript.
    const partial = `${directory()}catalog.part`;
    let reported: number | null | undefined;

    const task = files.createDownloadResumable(
      streamPath(offlinePath("catalog.sqlite", country)),
      partial,
      { headers: await authHeaders() },
      // Reported by the whole percent: a callback per chunk would redraw the bar
      // hundreds of times a second for nothing visible.
      (progress) => {
        const percent = percentWritten(progress, manifest.plainBytes);

        if (percent === reported) {
          return;
        }

        reported = percent;
        onProgress(percent === null ? null : percent / 100);
      }
    );

    try {
      const done = await task.downloadAsync();

      if (done === undefined) {
        return false;
      }

      // An error page lands in the file like a catalogue would: never swap it in.
      if (done.status !== 200) {
        await files.deleteAsync(partial, { idempotent: true });

        return false;
      }

      swapping = swapIn(manifest, country, partial);
      await swapping;

      return true;
    } catch {
      await files.deleteAsync(partial, { idempotent: true });

      return false;
    } finally {
      swapping = null;
    }
  };

  /** Writes the delta's rows in one transaction, so a failure leaves the file as it was. */
  const writeDelta = async (
    database: CatalogDatabase,
    delta: Delta,
    products: number
  ): Promise<void> => {
    const columns = FICHE_COLUMNS.filter((column) => column !== "image");
    // A delete then an insert rather than a replace: the triggers keeping the
    // search index in step only fire on those.
    const remove = "delete from products where barcode = ?";
    const insert = `insert into products (${columns.join(", ")}) values (${columns.map(() => "?").join(", ")})`;

    await database.withExclusiveTransactionAsync(async (transaction) => {
      // Prepared once: thousands of rows compiled one by one is most of the time spent.
      const removing = await transaction.prepareAsync(remove);
      const inserting = await transaction.prepareAsync(insert);

      try {
        await inTurn(delta.upserts, async (row) => {
          await removing.executeAsync(row.barcode);
          await inserting.executeAsync(
            ...columns.map((column) => row[column] ?? null)
          );
        });

        await inTurn(delta.deleted, (barcode) =>
          removing.executeAsync(barcode)
        );
      } finally {
        await removing.finalizeAsync();
        await inserting.finalizeAsync();
      }

      await transaction.runAsync(
        "insert or replace into meta (key, value) values ('products', ?)",
        String(products)
      );
    });
  };

  /**
   * Applies what changed rather than fetching everything again: a monthly
   * update is a few hundred kilobytes of moved figures, not thirty megabytes
   * of products that did not move. Only when the phone holds exactly the build
   * the delta starts from, of the same country; otherwise the full file is the update.
   */
  const applyDelta = async (manifest: OfflineManifest): Promise<boolean> => {
    const state = await offlineState();

    if (
      !manifest.delta ||
      state.country === null ||
      state.country !== manifest.country
    ) {
      return false;
    }

    if (state.version !== manifest.delta.from) {
      return false;
    }

    let delta: Delta;

    try {
      delta = await fetchDelta(offlinePath("delta.json", state.country));
    } catch {
      return false;
    }

    if (delta.to !== manifest.version) {
      return false;
    }

    const database = await open();

    if (database === null) {
      return false;
    }

    try {
      await writeDelta(database, delta, manifest.products);
    } catch {
      return false;
    }

    await storage.setMany({
      [PRODUCTS_KEY]: String(manifest.products),
      [VERSION_KEY]: manifest.version,
    });

    return true;
  };

  const removeCatalog = async (): Promise<void> => {
    await close();

    // Every country's file, so nothing a switch left behind outlives the choice to remove.
    await inTurn(OFFLINE_COUNTRIES, (country) =>
      files.deleteAsync(`${directory()}${databaseOf(country)}`, {
        idempotent: true,
      })
    );

    await storage.removeMany([VERSION_KEY, PRODUCTS_KEY, COUNTRY_KEY]);
  };

  /**
   * The whole point of the download: a barcode answered with no network. The
   * mark is derived here exactly as the server derives it.
   */
  const lookupOffline = async (barcode: string): Promise<Product | null> => {
    const database = await open();

    if (database === null) {
      return null;
    }

    const row = await database
      .getFirstAsync<Row>(
        `select ${SELECT_FICHE} from products p where p.barcode = ?`,
        barcode
      )
      .catch(() => null);

    if (row === null || row === undefined) {
      return null;
    }

    return toProduct(row, await verdictsOf(database));
  };

  /** A file built before the index: a scan of the names, % and _ taken as letters. */
  const scanNames = async (
    database: CatalogDatabase,
    query: string,
    limit: number
  ): Promise<Product[]> => {
    const pattern = `%${query.replaceAll(/[\\%_]/gu, "\\$&")}%`;

    const rows = await database
      .getAllAsync<Row>(
        `select ${SELECT_FICHE} from products p where p.name like ? escape '\\' order by length(p.name) asc limit ?`,
        pattern,
        limit
      )
      .catch(() => []);

    const known = await verdictsOf(database);

    return rows.map((row) => toProduct(row, known));
  };

  /**
   * Products whose name holds every word typed, accents aside, shortest first:
   * the catalogue on the phone answers in a few milliseconds and owes nothing
   * to a rate limiter. A file built before the index falls back to a scan.
   */
  const searchOffline = async (
    query: string,
    limit = 20
  ): Promise<Product[]> => {
    const database = await open();

    if (database === null) {
      return [];
    }

    indexed ??=
      (await database
        .getFirstAsync<{ found: number }>(
          "select 1 as found from sqlite_master where name = 'products_fts'"
        )
        .catch(() => null)) !== null;

    if (!indexed) {
      return scanNames(database, query, limit);
    }

    const match = indexMatch(query);

    if (match === null) {
      return [];
    }

    const rows = await database
      .getAllAsync<Row>(
        `select ${SELECT_FICHE} from products_fts f join products p on p.id = f.rowid
       where products_fts match ? order by length(p.name) asc limit ?`,
        match,
        limit
      )
      .catch(() => []);

    const known = await verdictsOf(database);

    return rows.map((row) => toProduct(row, known));
  };

  return {
    applyDelta,
    downloadCatalog,
    fetchManifest,
    lookupOffline,
    offlineState,
    removeCatalog,
    searchOffline,
    suggestedCountry,
  };
};
