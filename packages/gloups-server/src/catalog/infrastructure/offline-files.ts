import { DEFAULT_OFFLINE_COUNTRY, type OfflineCountry, readOfflineCountry } from '../domain/offline-country';

/** How the Open Food Facts export tags a product sold in each country. */
const EXPORT_TAG: Record<OfflineCountry, string> = {
  fr: 'en:france',
  us: 'en:united-states',
};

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
export function soldIn(countriesTags: string, country: OfflineCountry): boolean {
  const wanted = EXPORT_TAG[country];
  return countriesTags.split(',').some((tag) => tag.trim() === wanted);
}

/** The country a build was asked for with `--country fr|us`, France when none is named. */
export function countryArgument(argv: readonly string[]): OfflineCountry {
  const at = argv.findIndex((argument) => argument === '--country' || argument.startsWith('--country='));
  if (at === -1) return DEFAULT_OFFLINE_COUNTRY;

  const argument = argv[at] ?? '';
  const value = argument.includes('=') ? argument.slice(argument.indexOf('=') + 1) : argv[at + 1];
  const country = value === undefined ? null : readOfflineCountry(value);
  if (country === null) throw new Error(`unknown_country_${value ?? 'missing'}`);
  return country;
}
