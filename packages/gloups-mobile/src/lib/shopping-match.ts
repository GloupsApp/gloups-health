import type { ShoppingItem } from "@gloups/contracts";

import { sorted } from "./sorted";

/** Common words that match everything and therefore mean nothing here. */
const NOISE = new Set([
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
const ENGLISH_NOISE = new Set([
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

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((word) => !ENGLISH_NOISE.has(word))
    .flatMap((word) =>
      word
        .normalize("NFD")
        .replaceAll(/[̀-ͯ]/gu, "")
        .split(/[^a-z0-9]+/u)
    )
    .filter((word) => word.length > 2 && !NOISE.has(word));

/**
 * The line of the list this product answers. A barcode says "Filet de cabillaud
 * MSC 2x130g" where the list says "Cabillaud", so one meaningful word in common
 * is the match, and the shortest line wins when several fit.
 */
export const matchingItem = (
  productName: string,
  items: ShoppingItem[]
): ShoppingItem | null => {
  const inProduct = new Set(words(productName));

  if (inProduct.size === 0) {
    return null;
  }

  const hits = items
    .filter((item) => !item.checked)
    .filter((item) => words(item.name).some((word) => inProduct.has(word)));

  return (
    sorted(hits, (left, right) => left.name.length - right.name.length)[0] ??
    null
  );
};
