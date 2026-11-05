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
  barcode: string;
  name: string;
  brand: string | null;
  kcal: number;
  sugars: number | null;
  salt: number | null;
  grade: string | null;
  nova: number | null;
  servingG: number | null;
  packageG: number | null;
  imageUrl: string | null;
  scans: number | null;
}

/**
 * The same house under its many spellings: the export writes "Coca-Cola",
 * "Coca Cola" and sometimes nothing at all. A missing brand cannot contradict
 * one, so the names alone decide there.
 */
function sameBrand(left: string | null, right: string | null): boolean {
  const ours = fold(left ?? '').replace(/[^a-z0-9]/g, '');
  const theirs = fold(right ?? '').replace(/[^a-z0-9]/g, '');
  if (ours === '' || theirs === '') return true;
  return ours.startsWith(theirs) || theirs.startsWith(ours);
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
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/** What the name says once the box, the size and the brand are taken off it. */
export function tokensOf(name: string, brand: string | null): string[] {
  const owned = new Set(fold(brand ?? '').split(/[^a-z0-9]+/).filter((word) => word.length > 1));

  return fold(name)
    .split(/[^a-z0-9]+/)
    .filter(
      (word) =>
        word.length > 1 &&
        !owned.has(word) &&
        !PACKAGING.has(word) &&
        !COMMON.has(word) &&
        !SIZE.test(word) &&
        !COUNT.test(word) &&
        !/^\d+$/.test(word),
    );
}

/**
 * Two words are the same word when one is the start of the other: retail
 * labels are cut mid-word, and "loc" is "loco" with the last letter gone.
 */
function alike(left: string, right: string): boolean {
  if (left === right) return true;
  const short = left.length < right.length ? left : right;
  const long = short === left ? right : left;
  return short.length >= 3 && long.startsWith(short);
}

/** The size printed on the pack, when the name or the fields say it plainly. */
function size(entry: Entry): number | null {
  const written = /(\d+([.,]\d+)?)\s*(cl|ml|l|g|kg)\b/.exec(fold(entry.name));
  if (written !== null) {
    const value = Number.parseFloat(written[1]!.replace(',', '.'));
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
export function sameProduct(left: Entry, right: Entry): boolean {
  if (!sameBrand(left.brand, right.brand)) return false;

  const ours = meaningful(left);
  const theirs = meaningful(right);
  if (ours.length === 0 || theirs.length === 0) return false;

  const shared = ours.filter((word) => theirs.some((other) => alike(word, other)));
  const longer = ours.length >= theirs.length ? ours : theirs;
  // A name of one word says little: "coca cola zero" and "coca cola cherry
  // zero" share all of the shorter one, and are two drinks. Only a word that
  // qualifies a product may be the difference.
  if (Math.min(ours.length, theirs.length) === 1) {
    const extra = longer.filter((word) => !shared.some((word2) => alike(word, word2)));
    if (extra.some((word) => !MODIFIERS.has(word))) return false;
  }
  // More than half the shorter name, and at least one word that names this
  // product rather than its category: "ultra red" and "ultra violet" share
  // exactly half their words, and are two drinks.
  if (shared.length / Math.min(ours.length, theirs.length) < 0.6) return false;
  if (!shared.some((word) => word.length >= 4)) return false;

  if (conflicting(left, right)) return false;

  const ourSize = size(left);
  const theirSize = size(right);
  if (ourSize !== null && theirSize !== null && Math.abs(ourSize - theirSize) > 1) return false;

  return Math.abs(left.kcal - right.kcal) <= Math.max(5, 0.15 * Math.max(left.kcal, right.kcal));
}

/** The words of one name that the other does not have, flavours and ranges. */
function unmatched(ours: readonly string[], theirs: readonly string[]): string[] {
  return ours.filter((word) => !MODIFIERS.has(word) && !theirs.some((other) => alike(word, other)));
}

/**
 * Two names that each hold a word the other does not are two products:
 * "juiced monster ripper" and "juiced monster mango" are a chain waiting to
 * happen, and one such chain swallowed a whole range.
 */
export function conflicting(left: Entry, right: Entry): boolean {
  const ours = meaningful(left);
  const theirs = meaningful(right);
  return (
    unmatched(ours, theirs).some((word) => word.length >= 4) &&
    unmatched(theirs, ours).some((word) => word.length >= 4)
  );
}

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
  const letters = entry.name.replace(/[^a-zA-Z]/g, '');
  if (letters.length > 3 && letters === letters.toUpperCase()) return false;
  return !fold(entry.name)
    .split(/[^a-z0-9]+/)
    .some((word) => PACKAGING.has(word) || SIZE.test(word) || COUNT.test(word));
}

/**
 * The rows that survive, one per product. The kept row is the one someone can
 * read, the most scanned of those, and it borrows from the others what it is
 * missing: the shelf's own favourite is often the retail label, which carries
 * the Nutri-Score but not a name anyone would recognise.
 */
export function groupProducts<T extends Entry>(rows: readonly T[]): T[] {
  return resolveGroups(rows).map((group) => group.kept);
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
    const matching = groups.filter(
      (group) =>
        group.some((other) => sameProduct(row, other)) &&
        !group.some((other) => conflicting(row, other)),
    );
    for (const group of matching.slice(1)) groups.splice(groups.indexOf(group), 1);
    if (matching.length === 0) groups.push([row]);
    else matching[0]!.push(row, ...matching.slice(1).flat());
  }

  return groups.map((group) => {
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
      scans: group.reduce((total, row) => total + (row.scans ?? 0), 0),
    } as T;

    return { kept: filledIn, members: group };
  });
}
