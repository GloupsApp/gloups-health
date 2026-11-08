import * as FileSystem from 'expo-file-system/legacy';
import * as SQLite from 'expo-sqlite';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { assessNutrients, scoreProduct, type AdditiveRisk } from '@gloups/contracts';
import type { Product } from '@/store/product';
import { apiFetch, authHeaders, streamPath } from '@/api/client';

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

interface Delta {
  from: string;
  to: string;
  upserts: Row[];
  deleted: string[];
}

export interface OfflineState {
  version: string | null;
  products: number;
}

const VERSION_KEY = 'gloups.catalog.version';
const PRODUCTS_KEY = 'gloups.catalog.products';
const DATABASE = 'catalog-fr.db';

interface Row {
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

/** The open database, shared by callers racing to open it. */
let opening: Promise<SQLite.SQLiteDatabase | null> | null = null;
/** Set while a new file replaces the old: opening then would recreate an empty one. */
let swapping: Promise<void> | null = null;
/** Whether the file holds the search index; files built before it only allow a scan. */
let indexed: boolean | null = null;
/**
 * The EFSA verdicts the file carries, read once per open file. Null for a file
 * built before they travelled with it.
 */
let verdicts: Promise<Verdicts | null> | null = null;

interface Verdict {
  name: string;
  risk: AdditiveRisk;
  adi: string | null;
  sourceUrl: string | null;
}
type Verdicts = Map<string, Verdict>;

const RISKS: ReadonlySet<string> = new Set<AdditiveRisk>(['high', 'moderate', 'none', 'unknown']);

/** What a fiche needs, so the scan count of a row is not read for nothing. */
const FICHE_COLUMNS = [
  'barcode', 'name', 'brand', 'kcal', 'protein', 'carb', 'fat', 'fiber', 'sugars', 'satfat',
  'salt', 'grade', 'nova', 'additives', 'allergens', 'organic', 'serving', 'package', 'image',
] as const;
const SELECT_FICHE = FICHE_COLUMNS.map((column) => `p.${column}`).join(', ');

function directory(): string {
  return `${FileSystem.documentDirectory}SQLite/`;
}

export async function offlineState(): Promise<OfflineState> {
  const stored = await AsyncStorage.getMany([VERSION_KEY, PRODUCTS_KEY]);
  return { version: stored[VERSION_KEY] ?? null, products: Number(stored[PRODUCTS_KEY] ?? '0') };
}

export async function fetchManifest(): Promise<OfflineManifest | null> {
  try {
    return await apiFetch<OfflineManifest>('/catalog/offline/manifest');
  } catch {
    return null;
  }
}

/**
 * Downloads the catalogue and swaps it in only once it is whole: a half
 * written database that answers wrong is worse than no database at all.
 */
export async function downloadCatalog(
  manifest: OfflineManifest,
  /** Null while the size is unknown: a bar at nought reads as a failure. */
  onProgress: (fraction: number | null) => void,
): Promise<boolean> {
  await FileSystem.makeDirectoryAsync(directory(), { intermediates: true }).catch(() => undefined);

  // The server sends it gzipped with Content-Encoding, so what lands here is
  // already a plain SQLite file: no inflate to write in JavaScript.
  const partial = `${directory()}catalog.part`;
  let reported: number | null | undefined;
  const task = FileSystem.createDownloadResumable(
    streamPath('/catalog/offline/catalog.sqlite'),
    partial,
    { headers: await authHeaders() },
    // The file travels gzipped, so the system cannot say how large it will be
    // once written and reports -1. The build records that size for this.
    // Reported by the whole percent: a callback per chunk would redraw the bar
    // hundreds of times a second for nothing visible.
    ({ totalBytesWritten, totalBytesExpectedToWrite }) => {
      const expected =
        totalBytesExpectedToWrite > 0 ? totalBytesExpectedToWrite : (manifest.plainBytes ?? 0);
      const percent = expected > 0 ? Math.min(100, Math.floor((totalBytesWritten / expected) * 100)) : null;
      if (percent === reported) return;
      reported = percent;
      onProgress(percent === null ? null : percent / 100);
    },
  );

  try {
    const done = await task.downloadAsync();
    if (done === undefined) return false;

    swapping = (async () => {
      await close();
      const target = `${directory()}${DATABASE}`;
      await FileSystem.deleteAsync(target, { idempotent: true });
      await FileSystem.moveAsync({ from: partial, to: target });
      await AsyncStorage.setMany({
        [VERSION_KEY]: manifest.version,
        [PRODUCTS_KEY]: String(manifest.products),
      });
    })();
    await swapping;
    return true;
  } catch {
    await FileSystem.deleteAsync(partial, { idempotent: true });
    return false;
  } finally {
    swapping = null;
  }
}

/**
 * Applies what changed rather than fetching everything again: a monthly
 * update is a few hundred kilobytes of moved figures, not thirty megabytes
 * of products that did not move. Only when the phone holds exactly the build
 * the delta starts from; otherwise the full file is the update.
 */
export async function applyDelta(manifest: OfflineManifest): Promise<boolean> {
  const state = await offlineState();
  if (!manifest.delta || state.version !== manifest.delta.from) return false;

  let delta: Delta;
  try {
    delta = await apiFetch<Delta>('/catalog/offline/delta.json');
  } catch {
    return false;
  }
  if (delta.to !== manifest.version) return false;

  const db = await open();
  if (db === null) return false;

  const columns = FICHE_COLUMNS.filter((column) => column !== 'image');
  // A delete then an insert rather than a replace: the triggers keeping the
  // search index in step only fire on those.
  const remove = 'delete from products where barcode = ?';
  const insert = `insert into products (${columns.join(', ')}) values (${columns.map(() => '?').join(', ')})`;

  try {
    await db.withExclusiveTransactionAsync(async (tx) => {
      // Prepared once: thousands of rows compiled one by one is most of the time spent.
      const removing = await tx.prepareAsync(remove);
      const inserting = await tx.prepareAsync(insert);
      try {
        for (const row of delta.upserts) {
          await removing.executeAsync(row.barcode);
          await inserting.executeAsync(columns.map((column) => row[column] ?? null));
        }
        for (const barcode of delta.deleted) await removing.executeAsync(barcode);
      } finally {
        await removing.finalizeAsync();
        await inserting.finalizeAsync();
      }
      await tx.runAsync("insert or replace into meta (key, value) values ('products', ?)", String(manifest.products));
    });
  } catch {
    return false;
  }

  await AsyncStorage.setMany({
    [VERSION_KEY]: manifest.version,
    [PRODUCTS_KEY]: String(manifest.products),
  });
  return true;
}

export async function removeCatalog(): Promise<void> {
  await close();
  await FileSystem.deleteAsync(`${directory()}${DATABASE}`, { idempotent: true });
  await AsyncStorage.removeMany([VERSION_KEY, PRODUCTS_KEY]);
}

function open(): Promise<SQLite.SQLiteDatabase | null> {
  opening ??= (async () => {
    if (swapping !== null) await swapping.catch(() => undefined);
    const { version } = await offlineState();
    if (version === null) return null;
    try {
      return await SQLite.openDatabaseAsync(DATABASE);
    } catch {
      return null;
    }
  })();
  // A failure is asked again next time: the file may be there by then.
  void opening.then((database) => {
    if (database === null) opening = null;
  });
  return opening;
}

async function close(): Promise<void> {
  const opened = opening;
  opening = null;
  indexed = null;
  verdicts = null;
  try {
    await (await opened)?.closeAsync();
  } catch {
    // Already closed, or never opened.
  }
}

function verdictsOf(database: SQLite.SQLiteDatabase): Promise<Verdicts | null> {
  verdicts ??= database
    .getAllAsync<{ code: string; name: string; risk: string; adi: string | null; source_url: string | null }>(
      'select code, name, risk, adi, source_url from additives',
    )
    .then(
      (rows) =>
        new Map(
          rows.map((row) => [
            row.code,
            {
              name: row.name,
              // A value this build does not know claims nothing.
              risk: RISKS.has(row.risk) ? (row.risk as AdditiveRisk) : 'unknown',
              adi: row.adi,
              sourceUrl: row.source_url,
            },
          ]),
        ),
    )
    // No such table: the file predates the verdicts.
    .catch(() => null);
  return verdicts;
}

/**
 * The whole point of the download: a barcode answered with no network. The
 * mark is derived here exactly as the server derives it.
 */
export async function lookupOffline(barcode: string): Promise<Product | null> {
  const database = await open();
  if (database === null) return null;

  const row = await database
    .getFirstAsync<Row>(`select ${SELECT_FICHE} from products p where p.barcode = ?`, barcode)
    .catch(() => null);
  if (row === null || row === undefined) return null;

  return toProduct(row, await verdictsOf(database));
}

/**
 * Products whose name holds every word typed, accents aside, shortest first:
 * the catalogue on the phone answers in a few milliseconds and owes nothing
 * to a rate limiter. A file built before the index falls back to a scan.
 */
export async function searchOffline(query: string, limit = 20): Promise<Product[]> {
  const database = await open();
  if (database === null) return [];

  indexed ??= (await database
    .getFirstAsync<{ found: number }>("select 1 as found from sqlite_master where name = 'products_fts'")
    .catch(() => null)) !== null;

  if (!indexed) {
    // % and _ typed in the box are letters, not wildcards.
    const pattern = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
    const rows = await database
      .getAllAsync<Row>(
        `select ${SELECT_FICHE} from products p where p.name like ? escape '\\' order by length(p.name) asc limit ?`,
        pattern,
        limit,
      )
      .catch(() => []);
    const known = await verdictsOf(database);
    return rows.map((row) => toProduct(row, known));
  }

  // One prefix query per word, cut exactly where the tokenizer cuts, so each
  // stays a single token: the index keeps no positions for phrases. A lone
  // letter beside other words would only slow the search down.
  const words = query.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 0);
  const kept = words.length > 1 ? words.filter((word) => word.length > 1) : words;
  if (kept.length === 0) return [];
  const match = kept.map((word) => `"${word}"*`).join(' ');

  const rows = await database
    .getAllAsync<Row>(
      `select ${SELECT_FICHE} from products_fts f join products p on p.id = f.rowid
       where products_fts match ? order by length(p.name) asc limit ?`,
      match,
      limit,
    )
    .catch(() => []);
  const known = await verdictsOf(database);
  return rows.map((row) => toProduct(row, known));
}

function toProduct(row: Row, known: Verdicts | null): Product {
  const additives = row.additives === null ? [] : row.additives.split(',');
  // Read the way the API reads them: an additive the taxonomy lacks has no
  // verdict, which is "unknown", never "safe". A file built before the
  // verdicts travelled could not say, so there every additive is unread.
  const missing = known === null ? ('unread' as const) : ('unknown' as const);
  const facts = additives.map((code) => {
    const verdict = known?.get(code);
    return verdict
      ? { code, ...verdict }
      : { code, name: code.toUpperCase(), risk: missing, adi: null, sourceUrl: null };
  });

  return {
    barcode: row.barcode,
    name: row.name,
    brand: row.brand,
    kcalPer100: row.kcal,
    proteinPer100: row.protein ?? 0,
    carbPer100: row.carb ?? 0,
    fatPer100: row.fat ?? 0,
    fiberPer100: row.fiber ?? 0,
    alcoholPer100: 0,
    sugarsPer100: row.sugars,
    satFatPer100: row.satfat,
    saltPer100: row.salt,
    nutriscoreGrade: row.grade,
    novaGroup: row.nova,
    organic: row.organic === 1,
    allergens: row.allergens === null ? [] : row.allergens.split(','),
    ingredients: null,
    imageUrl: row.image ?? null,
    portions: portionsFor(row),
    additiveFacts: facts,
    score: scoreProduct({
      nutriscoreGrade: row.grade,
      novaGroup: row.nova,
      additives: facts.map(({ code, risk }) => ({ code, risk })),
      organic: row.organic === 1,
    }),
    nutrients: assessNutrients({
      energyKcal: row.kcal,
      sugars: row.sugars,
      saturatedFat: row.satfat,
      fat: row.fat,
      salt: row.salt,
      fiber: row.fiber,
      protein: row.protein,
      beverage: false,
    }),
  };
}

function portionsFor(row: Row): { label: string; grams: number }[] {
  const grams = [100, row.serving, row.package].filter(
    (value): value is number => value !== null && value > 0,
  );
  return [...new Set(grams)]
    .sort((a, b) => a - b)
    .slice(0, 4)
    .map((value) => ({ label: `${Math.round(value)}\u00a0g`, grams: value }));
}
