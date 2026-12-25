import { type Entry, resolveGroups } from '@gloups/domain/rules/grouping';
import { Array as Arr, pipe, String as Str } from 'effect';

/** A brand on this many products is a name so vague it says nothing, and too many to compare. */
const CROWD = 600;

const brandKey = ({ brand }: Entry) =>
  pipe(
    brand ?? '',
    Str.normalize('NFD'),
    Str.replace(/\p{M}/gu, ''),
    Str.toLowerCase,
    Str.replace(/[^a-z0-9]/g, ''),
  );

/**
 * For each barcode, the barcode its product is known by. Open Food Facts has no
 * notion of a product, only of a barcode, so the same drink comes three or four
 * times. Grouped while someone waits, only the rows of their search could be
 * compared; here the whole catalogue is, brand by brand.
 */
export function canonicalIds(entries: Iterable<Entry>): ReadonlyMap<string, string> {
  const brands = new Map<string, Entry[]>();
  for (const entry of entries) {
    const key = brandKey(entry);
    const brand = brands.get(key);
    if (brand === undefined) brands.set(key, [entry]);
    else brand.push(entry);
  }

  const canonical = new Map<string, string>();
  for (const [key, brand] of brands) {
    const comparable = key !== '' && brand.length <= CROWD;
    for (const block of comparable ? [brand] : Arr.map(brand, Arr.of)) {
      for (const { kept, members } of resolveGroups(block)) {
        for (const { barcode } of members) canonical.set(barcode, kept.barcode);
      }
    }
  }
  return canonical;
}
