/**
 * One product, however many barcodes carry it.
 *
 * Open Food Facts keys everything by barcode and has no notion of a product,
 * so the same drink arrives three times: once under its retail short label
 * ("BTE 50CL MONSTER MANGO LOC", cut to thirty characters by the standard),
 * once under a tidy name, once under a wordy one. They are matched on what is
 * left of their names when the packaging is stripped, never on their figures:
 * a whole sugar-free range shares one nutrition vector, while two honest
 * labels for one drink differ by a rounding step.
 */

import * as Arr from 'effect/Array';
import { dual, pipe } from 'effect/Function';
import * as Str from 'effect/String';

/** Words that describe a box rather than what is in it. */
const PACKAGING = new Set([
  'bte', 'bt', 'boite', 'briq', 'brique', 'pqt', 'paquet', 'sch', 'sachet', 'pack', 'lot',
  'bouteille', 'canette', 'cannette', 'flacon', 'pot', 'barquette', 'etui', 'boc', 'bocal',
  // What the container is made of, and how it travels: the shelf writes it,
  // the drink inside is the same.
  'pet', 'verre', 'alu', 'bidon', 'fardeau', 'frigo', 'slim', 'std', 'conso',
]);

/** Words too common in a food name to tell two products apart. */
const COMMON = new Set([
  'de', 'du', 'des', 'la', 'le', 'les', 'un', 'une', 'et', 'au', 'aux', 'en', 'sans', 'avec',
  'the', 'and', 'with', 'bio', 'nature', 'naturel', 'gout', 'saveur', 'format', 'new', 'nouveau',
]);

/** Words that qualify a product without making it another one. */
const MODIFIERS = new Set([
  'zero', 'sucre', 'sucres', 'sugar', 'free', 'light', 'classic', 'original', 'max', 'recette',
  'formule', 'edition', 'limited', 'pur', 'extra',
]);

const SIZE = /^\d+([.,]\d+)?(cl|ml|l|g|kg|mg|dl|cc|oz)$/;
const COUNT = /^(x\d+|\d+x)$/;

export interface Entry {
  readonly barcode: string;
  readonly name: string;
  readonly brand: string | null;
  readonly kcal: number;
  readonly sugars: number | null;
  readonly salt: number | null;
  readonly grade: string | null;
  readonly nova: number | null;
  readonly servingG: number | null;
  readonly packageG: number | null;
  readonly imageUrl: string | null;
  readonly scans: number | null;
}

/**
 * The same house under its many spellings: the export writes "Coca-Cola",
 * "Coca Cola" and sometimes nothing at all. A missing brand cannot contradict
 * one, so the names alone decide there.
 */
function sameBrand(left: string | null, right: string | null): boolean {
  const ours = Str.replace(fold(left ?? ''), /[^a-z0-9]/g, '');
  const theirs = Str.replace(fold(right ?? ''), /[^a-z0-9]/g, '');
  if (ours === '' || theirs === '') return true;
  return Str.startsWith(ours, theirs) || Str.startsWith(theirs, ours);
}

/**
 * The words that name the product. A jar called after its own brand keeps
 * them: stripping "Nutella" from "Nutella" would leave nothing to match on.
 */
function meaningful(entry: Entry): string[] {
  const stripped = tokensOf(entry.name, entry.brand);
  return stripped.length > 0 ? stripped : tokensOf(entry.name, null);
}

function fold(value: string): string {
  return pipe(value, Str.normalize('NFD'), Str.replace(/[̀-ͯ]/g, ''), Str.toLowerCase);
}

/** What the name says once the box, the size and the brand are taken off it. */
export const tokensOf: {
  (brand: string | null): (name: string) => string[];
  (name: string, brand: string | null): string[];
} = dual(2, (name: string, brand: string | null): string[] => {
  const owned = new Set(
    Arr.filter(Str.split(fold(brand ?? ''), /[^a-z0-9]+/), (word) => word.length > 1),
  );

  return Arr.filter(
    Str.split(fold(name), /[^a-z0-9]+/),
    (word) =>
      word.length > 1 &&
      !owned.has(word) &&
      !PACKAGING.has(word) &&
      !COMMON.has(word) &&
      !SIZE.test(word) &&
      !COUNT.test(word) &&
      !/^\d+$/.test(word),
  );
});

/**
 * Two words are the same word when one is the start of the other: retail
 * labels are cut mid-word, and "loc" is "loco" with the last letter gone.
 */
function alike(left: string, right: string): boolean {
  if (left === right) return true;
  const short = left.length < right.length ? left : right;
  const long = short === left ? right : left;
  return short.length >= 3 && Str.startsWith(long, short);
}

/** The size printed on the pack, when the name or the fields say it plainly. */
function size(entry: Entry): number | null {
  const written = /(\d+([.,]\d+)?)\s*(cl|ml|l|g|kg)\b/.exec(fold(entry.name));
  if (written !== null) {
    const value = Number.parseFloat(Str.replace(written[1]!, ',', '.'));
    const unit = written[3]!;
    if (Number.isFinite(value)) {
      if (unit === 'l' || unit === 'kg') return value * 1000;
      if (unit === 'cl') return value * 10;
      return value;
    }
  }
  return entry.packageG;
}

/**
 * Whether two rows describe the same product. The name decides, the rest can
 * only forbid: a different declared size is a different product by the GS1
 * rules, and energy that far apart is a different food whatever the words say.
 */
export const sameProduct: {
  (right: Entry): (left: Entry) => boolean;
  (left: Entry, right: Entry): boolean;
} = dual(2, (left: Entry, right: Entry): boolean => {
  if (!sameBrand(left.brand, right.brand)) return false;

  const ours = meaningful(left);
  const theirs = meaningful(right);
  if (ours.length === 0 || theirs.length === 0) return false;

  const shared = Arr.filter(ours, (word) => Arr.some(theirs, (other) => alike(word, other)));
  const longer = ours.length >= theirs.length ? ours : theirs;
  // A name of one word says little: "coca cola zero" and "coca cola cherry
  // zero" share all of the shorter one, and are two drinks. Only a word that
  // qualifies a product may be the difference.
  if (Math.min(ours.length, theirs.length) === 1) {
    const extra = Arr.filter(longer, (word) => !Arr.some(shared, (word2) => alike(word, word2)));
    if (Arr.some(extra, (word) => !MODIFIERS.has(word))) return false;
  }
  // More than half the shorter name, and at least one word that names this
  // product rather than its category: "ultra red" and "ultra violet" share
  // exactly half their words, and are two drinks.
  if (shared.length / Math.min(ours.length, theirs.length) < 0.6) return false;
  if (!Arr.some(shared, (word) => word.length >= 4)) return false;

  if (conflicting(left, right)) return false;

  const ourSize = size(left);
  const theirSize = size(right);
  if (ourSize !== null && theirSize !== null && Math.abs(ourSize - theirSize) > 1) return false;

  return Math.abs(left.kcal - right.kcal) <= Math.max(5, 0.15 * Math.max(left.kcal, right.kcal));
});

/** The words of one name that the other does not have, flavours and ranges. */
function unmatched(ours: readonly string[], theirs: readonly string[]): string[] {
  return Arr.filter(
    ours,
    (word) => !MODIFIERS.has(word) && !Arr.some(theirs, (other) => alike(word, other)),
  );
}

/**
 * Two names that each hold a word the other does not are two products:
 * "juiced monster ripper" and "juiced monster mango" are a chain waiting to
 * happen, and one such chain swallowed a whole range.
 */
export const conflicting: {
  (right: Entry): (left: Entry) => boolean;
  (left: Entry, right: Entry): boolean;
} = dual(2, (left: Entry, right: Entry): boolean => {
  const ours = meaningful(left);
  const theirs = meaningful(right);
  return (
    Arr.some(unmatched(ours, theirs), (word) => word.length >= 4) &&
    Arr.some(unmatched(theirs, ours), (word) => word.length >= 4)
  );
});

/** How much of a fiche is filled in, which is what a group keeps. */
function filled(entry: Entry): number {
  return (
    (entry.grade === null ? 0 : 2) +
    (entry.nova === null ? 0 : 1) +
    (entry.imageUrl === null ? 0 : 1) +
    (entry.sugars === null ? 0 : 1) +
    (entry.salt === null ? 0 : 1) +
    (entry.servingG === null ? 0 : 1)
  );
}

/** A name someone would recognise: not shouted, not a box, not cut short. */
function readable(entry: Entry): boolean {
  const letters = Str.replace(entry.name, /[^a-zA-Z]/g, '');
  if (letters.length > 3 && letters === Str.toUpperCase(letters)) return false;
  return !Arr.some(
    Str.split(fold(entry.name), /[^a-z0-9]+/),
    (word) => PACKAGING.has(word) || SIZE.test(word) || COUNT.test(word),
  );
}

/**
 * The rows that survive, one per product. The kept row is the one someone can
 * read, the most scanned of those, and it borrows from the others what it is
 * missing: the shelf's own favourite is often the retail label, which carries
 * the Nutri-Score but not a name anyone would recognise.
 */
export function groupProducts<T extends Entry>(rows: readonly T[]): T[] {
  return Arr.map(resolveGroups(rows), (group) => group.kept);
}

/**
 * The same work, with the members kept: the nightly job writes one canonical
 * barcode on every row of a group, and needs to know who is in it.
 */
export function resolveGroups<T extends Entry>(rows: readonly T[]): { kept: T; members: T[] }[] {
  const groups: T[][] = [];

  for (const row of rows) {
    // Every group it belongs to, joined into one: a tidy name and a retail
    // label often meet only through the wordy fiche that shares both.
    // It has to look like one member and contradict none of them: joining on a
    // single resemblance is how a wordy fiche chains two flavours together.
    const matching = Arr.filter(
      groups,
      (group): boolean =>
        Arr.some(group, (other) => sameProduct(row, other)) &&
        !Arr.some(group, (other) => conflicting(row, other)),
    );
    for (const group of matching.slice(1)) groups.splice(groups.indexOf(group), 1);
    if (matching.length === 0) groups.push([row]);
    else matching[0]!.push(row, ...matching.slice(1).flat());
  }

  return Arr.map(groups, (group) => {
    const sorted = [...group].sort(
      (left, right) =>
        Number(readable(right)) - Number(readable(left)) ||
        (right.scans ?? 0) - (left.scans ?? 0) ||
        filled(right) - filled(left) ||
        left.name.length - right.name.length,
    );
    const kept = sorted[0]!;
    const richest = [...group].sort((left, right) => filled(right) - filled(left))[0]!;

    const filledIn = {
      ...kept,
      grade: kept.grade ?? richest.grade,
      nova: kept.nova ?? richest.nova,
      sugars: kept.sugars ?? richest.sugars,
      salt: kept.salt ?? richest.salt,
      servingG: kept.servingG ?? richest.servingG,
      packageG: kept.packageG ?? richest.packageG,
      imageUrl: kept.imageUrl ?? richest.imageUrl,
      // The group's own audience, so the shelf's favourite still ranks first.
      scans: Arr.reduce(group, 0, (total, row) => total + (row.scans ?? 0)),
    } as T;

    return { kept: filledIn, members: group };
  });
}
