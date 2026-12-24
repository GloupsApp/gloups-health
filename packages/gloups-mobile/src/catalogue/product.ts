import { EdgeApi } from "@gloups/contracts";
import type { Language } from "@gloups/domain/rules/language";
import {
  isValidBarcode,
  type PortionSuggestion,
} from "@gloups/domain/rules/product";
import type { ProductScore } from "@gloups/domain/rules/product-score";
import * as Arr from "effect/Array";
import { dual } from "effect/Function";
import * as HttpApiClient from "effect/http-api/HttpApiClient";
import * as Option from "effect/Option";

import { formatCalories } from "#format/format";
import type { Written } from "#i18n/format";
import { t } from "#i18n/index";
import type { Tone } from "#kit/theme";

import { expo } from "../../app.json";

const { catalogue } = HttpApiClient.urlBuilder(EdgeApi, {
  baseUrl: expo.extra.apiUrl,
});

/**
 * Where the packaging of a product is: our copy, never theirs, so that nobody
 * outside learns what is looked at. Null when there is none.
 */
export const pictureOf = ({
  barcode,
  imageUrl,
}: {
  readonly barcode: string;
  readonly imageUrl: string | null;
}): string | null =>
  imageUrl === null || !isValidBarcode(barcode)
    ? null
    : catalogue.image({ params: { code: barcode }, query: {} });

/** The same at its full size, for a page that knows the barcode alone. */
export const wholePictureOf = (barcode: string): string =>
  catalogue.image({ params: { code: barcode }, query: { size: "full" } });

/** The brand and the calories of a product, as the line under its name. */
export const perHundred: Written<{
  readonly brand: string | null;
  readonly kcalPer100: number;
}> = dual(
  2,
  (
    {
      brand,
      kcalPer100,
    }: { readonly brand: string | null; readonly kcalPer100: number },
    language: Language
  ) =>
    `${brand ?? t(language, "logging.productVerdict.noBrand")} · ${formatCalories(kcalPer100, language)} / 100\u00A0g`
);

/** The portion to start from: what the packaging declares is what people eat. */
export const firstPortion = (portions: readonly PortionSuggestion[]): number =>
  Arr.findFirst(portions, ({ grams }) => grams !== 100).pipe(
    Option.match({ onNone: () => 100, onSome: ({ grams }) => grams })
  );

type Band = ProductScore["band"];

/** The band of a score as a fill or a ring. */
export const BAND_FILL: Readonly<Record<Band, Tone>> = {
  bad: "danger",
  excellent: "positive",
  good: "positive",
  poor: "accent",
};

/** What is written on that fill. */
export const BAND_ON_FILL: Readonly<Record<Band, Tone>> = {
  bad: "onDanger",
  excellent: "onBand",
  good: "onBand",
  poor: "onBand",
};

/** The band as words on a card. */
export const BAND_TEXT: Readonly<Record<Band, Tone>> = {
  bad: "danger",
  excellent: "positiveText",
  good: "positiveText",
  poor: "accentText",
};
