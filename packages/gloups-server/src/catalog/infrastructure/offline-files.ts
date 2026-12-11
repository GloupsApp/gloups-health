import { withDefault } from '@gloups/contracts';
import { Array as Arr, Option, Schema, String as Str } from 'effect';
import { dual } from 'effect/Function';
import { DEFAULT_OFFLINE_COUNTRY, type OfflineCountry, readOfflineCountry } from '../domain/offline-country';

/** How the Open Food Facts export tags a product sold in each country. */
const EXPORT_TAG: Record<OfflineCountry, string> = {
  fr: 'en:france',
  us: 'en:united-states',
};

const offlineManifestSchema = Schema.Struct({
  /** Changes whenever a new catalogue is built; the phone compares it to its own. */
  version: Schema.String,
  products: Schema.Finite,
  bytes: Schema.Finite,
  /** The size once inflated, which is what a phone writes to disk. */
  plainBytes: Schema.optionalKey(Schema.Finite),
  country: Schema.String,
  /** What changed since the build before, for a phone that holds that one. */
  delta: withDefault(Schema.NullOr(Schema.Struct({ from: Schema.String, bytes: Schema.Finite })), null),
});

const decodeManifest = Schema.decodeEffect(Schema.fromJsonString(offlineManifestSchema));

export const decodeOfflineManifest = (input: string) => decodeManifest(input);

/**
 * Where a country's build lands, named the same way by the build that writes
 * the files and the API that serves them. France keeps the names it always had.
 */
export function offlineFiles(country: OfflineCountry) {
  return {
    catalog: `catalog-${country}.sqlite.gz`,
    delta: `catalog-${country}.delta.json.gz`,
    manifest: `catalog-${country}.json`,
  };
}

/**
 * Whether the export lists the product as sold in the country. Matched tag by
 * tag, so a country whose tag starts another one's never takes its products.
 */
export const soldIn: {
  (country: OfflineCountry): (countriesTags: string) => boolean;
  (countriesTags: string, country: OfflineCountry): boolean;
} = dual(2, (countriesTags: string, country: OfflineCountry): boolean => {
  const wanted = EXPORT_TAG[country];
  return Arr.some(Str.split(countriesTags, ','), (tag) => Str.trim(tag) === wanted);
});

/** The country a build was asked for with `--country fr|us`, France when none is named. */
export function countryArgument(argv: readonly string[]): OfflineCountry {
  const found = Arr.findFirstIndex(
    argv,
    (argument) => argument === '--country' || Str.startsWith(argument, '--country='),
  );
  if (Option.isNone(found)) return DEFAULT_OFFLINE_COUNTRY;
  const at = found.value;

  const argument = argv[at] ?? '';
  const value = Option.match(Str.indexOf(argument, '='), {
    onNone: () => argv[at + 1],
    onSome: (equals) => Str.slice(argument, equals + 1),
  });
  const country = value === undefined ? null : readOfflineCountry(value);
  if (country === null) throw new Error(`unknown_country_${value ?? 'missing'}`);
  return country;
}
