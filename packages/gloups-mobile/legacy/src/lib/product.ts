import type { ProductScore } from "@gloups/contracts";

import { streamPath } from "@/api/client";
import { t } from "@/i18n";
import type { Theme } from "@/theme/tokens";

/** Where to fetch a product's packaging shot: our copy, never theirs. */
export const productImage = (product: {
  barcode: string;
  imageUrl: string | null;
}): string | null =>
  product.imageUrl ? streamPath(`/catalog/image/${product.barcode}`) : null;

export const bandLabel = (band: ProductScore["band"]): string =>
  t(`logging.product.band.${band}`);

/** The band as a fill or a ring. Text on it takes theme.color.onBand. */
export const bandColor = (band: ProductScore["band"], theme: Theme): string => {
  if (band === "excellent" || band === "good") {
    return theme.color.positive;
  }

  return band === "poor" ? theme.color.accent : theme.color.danger;
};

/** The band as text on a card or surface. */
export const bandText = (band: ProductScore["band"], theme: Theme): string => {
  if (band === "excellent" || band === "good") {
    return theme.color.positiveText;
  }

  return band === "poor" ? theme.color.accentText : theme.color.danger;
};
