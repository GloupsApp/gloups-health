import { Array as Arr, Option } from 'effect';

/** The countries a phone can hold the catalogue of, each built from the same export. */
export const OFFLINE_COUNTRIES = ['fr', 'us'] as const;
export type OfflineCountry = (typeof OFFLINE_COUNTRIES)[number];

/** What a phone that names no country gets: the only catalogue the first builds knew. */
export const DEFAULT_OFFLINE_COUNTRY: OfflineCountry = 'fr';

/** The country asked for, the default when none is, or null for one we do not build. */
export function readOfflineCountry(value: string | undefined): OfflineCountry | null {
  if (value === undefined) return DEFAULT_OFFLINE_COUNTRY;
  return Option.getOrNull(Arr.findFirst(OFFLINE_COUNTRIES, (country) => country === value));
}
