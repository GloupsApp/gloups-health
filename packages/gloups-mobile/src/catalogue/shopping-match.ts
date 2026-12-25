import type { ShoppingItem } from "@gloups/domain/Kitchen/ShoppingItem";
import * as Arr from "effect/Array";
import { dual, flow } from "effect/Function";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Str from "effect/String";

/** Common words that match everything and therefore mean nothing here. */
const NOISE: ReadonlySet<string> = new Set([
  "de",
  "du",
  "des",
  "le",
  "la",
  "les",
  "un",
  "une",
  "au",
  "aux",
  "et",
  "en",
  "bio",
  "frais",
  "fraiche",
  "nature",
  "filet",
  "filets",
  "tranche",
  "tranches",
]);

/**
 * The same in English, checked before accents fall off: "the" means nothing,
 * "thé" is tea.
 */
const ENGLISH_NOISE: ReadonlySet<string> = new Set([
  "the",
  "and",
  "with",
  "fresh",
  "organic",
  "plain",
  "fillet",
  "fillets",
  "slice",
  "slices",
  "sliced",
]);

const words: (text: string) => string[] = flow(
  Str.toLowerCase,
  Str.split(/[^\p{L}\p{M}\p{N}]+/u),
  Arr.filter((word) => !ENGLISH_NOISE.has(word)),
  Arr.flatMap((word) =>
    Str.split(
      Str.replaceAll(Str.normalize("NFD")(word), /\p{M}/gu, ""),
      /[^a-z0-9]+/u
    )
  ),
  Arr.filter((word) => word.length > 2 && !NOISE.has(word))
);

const shortest = Order.mapInput(
  Order.Number,
  ({ name }: ShoppingItem) => name.length
);

/**
 * The line of the list this product answers. A barcode says "Filet de cabillaud
 * MSC 2x130g" where the list says "Cabillaud", so one meaningful word in common
 * is the match, and the shortest line wins when several fit.
 */
export const matchingItem: {
  (
    items: readonly ShoppingItem[]
  ): (productName: string) => Option.Option<ShoppingItem>;
  (
    productName: string,
    items: readonly ShoppingItem[]
  ): Option.Option<ShoppingItem>;
} = dual(2, (productName: string, items: readonly ShoppingItem[]) => {
  const inProduct = new Set(words(productName));
  const hits = Arr.filter(
    items,
    ({ checked, name }) =>
      !checked && Arr.some(words(name), (word) => inProduct.has(word))
  );

  return Arr.head(Arr.sort(hits, shortest));
});
