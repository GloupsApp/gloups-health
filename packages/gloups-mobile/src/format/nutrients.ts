import type { Language } from "@gloups/domain/rules/language";
import {
  marksOf,
  type NutrientFinding,
  type NutrientKey,
} from "@gloups/domain/rules/nutrient-levels";
import type { AdditiveFacts, ProductView } from "@gloups/domain/rules/product";
import * as Arr from "effect/Array";
import { dual } from "effect/Function";
import * as Num from "effect/Number";
import * as Str from "effect/String";

import { formatDecimal } from "../i18n/format.ts";
import type { Written } from "../i18n/format.ts";
import { t } from "../i18n/index.ts";

export interface Row {
  readonly key: string;
  readonly icon: string;
  readonly title: string;
  readonly detail: string;
  readonly level: string;
  readonly tone: "good" | "watch" | "bad";
  /** Nutrient rows open their own page; the derived ones have nothing more to say. */
  readonly nutrient: NutrientKey | null;
}

const NUTRIENT_ICON: Record<NutrientKey, string> = {
  energy: "M13 3 5 14h6l-1 7 8-11h-6z",
  fat: "M12 3c3.5 4 6 6.5 6 10a6 6 0 0 1-12 0c0-3.5 2.5-6 6-10z",
  fiber: "M12 21c0-6 3-9 8-10-1 6-4 9-8 10zM12 21c0-6-3-9-8-10 1 6 4 9 8 10z",
  protein: "M6 9a3 3 0 0 1 3-3h6a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h6a3 3 0 0 0 3-3",
  salt: "M9 9h6l1 11H8zM10 9V6h4v3",
  saturatedFat: "M12 3c3.5 4 6 6.5 6 10a6 6 0 0 1-12 0c0-3.5 2.5-6 6-10z",
  sugars: "M7 8h10l-1.5 11h-7zM9 8V6h6v2",
};

interface NutrientScale {
  readonly low: number;
  readonly high: number;
  readonly unit: "kcal" | "g" | "energyShare";
}

/** Where the two marks sit, so a level can be checked rather than believed. */
export const scaleOf = ({
  beverage,
  key,
}: {
  readonly key: NutrientKey;
  readonly beverage: boolean;
}): NutrientScale => {
  if (key === "fiber") {
    return { high: 6, low: 3, unit: "g" };
  }

  if (key === "protein") {
    return { high: 20, low: 12, unit: "energyShare" };
  }

  return {
    ...marksOf({ beverage, key }),
    unit: key === "energy" ? "kcal" : "g",
  };
};

const LEVEL_WORD = {
  high: "details.nutrients.level.high",
  low: "details.nutrients.level.low",
  moderate: "details.nutrients.level.moderate",
} as const;

/** Fibre and protein are good to have, so their levels read as a source or rich in. */
const levelKey = (finding: NutrientFinding) => {
  if (finding.key === "fiber" || finding.key === "protein") {
    return finding.level === "high"
      ? "details.nutrients.level.rich"
      : "details.nutrients.level.source";
  }

  return LEVEL_WORD[finding.level];
};

const novaTone = (group: number): Row["tone"] =>
  group >= 3 ? "watch" : "good";

/** Flagged as soon as one additive is, unchecked while any is unread. */
type AdditiveState = "flagged" | "unchecked" | "clear";

const additiveState = (flagged: number, unread: number): AdditiveState => {
  if (flagged > 0) {
    return "flagged";
  }

  if (unread > 0) {
    return "unchecked";
  }

  return "clear";
};

const ADDITIVE_LEVEL = {
  clear: "details.nutrients.additives.levelClear",
  flagged: "details.nutrients.additives.levelWatch",
  unchecked: "details.nutrients.additives.levelUnchecked",
} as const;

const ADDITIVE_TONE = {
  clear: "good",
  flagged: "bad",
  unchecked: "watch",
} as const satisfies Record<AdditiveState, Row["tone"]>;

/** NOVA groups 1 to 4, in plain words; anything else reads as processed. */
const novaLabel = (group: number, language: Language): string => {
  if (group === 1 || group === 2 || group === 3 || group === 4) {
    return t(language, `details.nutrients.nova.group${group}`);
  }

  return t(language, "details.nutrients.nova.group3");
};

/** A decimal the way the language writes it, never grouped: "2,5" or "2.5". */
const formatValue = (finding: NutrientFinding, language: Language): string => {
  const unit = finding.key === "energy" ? "kcal" : "g";
  const rounded = Num.round(finding.value, 1);

  return t(language, "details.nutrients.value", {
    unit,
    value: formatDecimal(rounded, language),
  });
};

/**
 * What is known of the additives. An additive whose verdict could not be
 * read is never counted as clear: until every one is read, the row only says
 * what is known and that the rest is unchecked.
 */
const additiveRow = (
  facts: readonly AdditiveFacts[],
  language: Language
): Row => {
  const flagged = Arr.filter(
    facts,
    (one) => one.risk === "high" || one.risk === "moderate"
  );

  const unread = Arr.filter(facts, (one) => one.risk === "unread");

  const named = t(language, "details.nutrients.additives.flagged", {
    codes: Arr.join(
      Arr.map(flagged, (one) => Str.toUpperCase(one.code)),
      ", "
    ),
    count: flagged.length,
  });

  const unchecked = t(language, "details.nutrients.additives.unchecked", {
    count: unread.length,
  });

  const noneFlagged = t(language, "details.nutrients.additives.noneFlagged");

  let detail = noneFlagged;

  if (flagged.length > 0) {
    detail = unread.length > 0 ? `${named}, ${unchecked}` : named;
  } else if (unread.length === facts.length) {
    detail = t(language, "details.nutrients.additives.allUnchecked", {
      count: facts.length,
    });
  } else if (unread.length > 0) {
    detail = `${noneFlagged}, ${unchecked}`;
  }

  const state = additiveState(flagged.length, unread.length);

  return {
    detail,
    icon: "M7 7h10v10H7zM10 4v3M14 4v3M10 17v3M14 17v3",
    key: "additives",
    level: t(language, ADDITIVE_LEVEL[state]),
    nutrient: null,
    title:
      facts.length === 1
        ? t(language, "details.nutrients.additives.titleOne")
        : t(language, "details.nutrients.additives.titleMany", {
            count: facts.length,
          }),
    tone: ADDITIVE_TONE[state],
  };
};

/** The label's figures, how far it is from the kitchen, its additives and its label. */
export type Rated = Pick<
  ProductView,
  "additiveFacts" | "novaGroup" | "nutrients" | "organic"
>;

/** Every reason to like or avoid this product, in one list. */
export const productRows: Written<Rated, Language, Row[]> = dual(
  2,
  (product: Rated, language: Language): Row[] => {
    const rows: Row[] = Arr.map(product.nutrients, (finding) => ({
      detail: formatValue(finding, language),
      icon: NUTRIENT_ICON[finding.key],
      key: finding.key,
      level: t(language, levelKey(finding)),
      nutrient: finding.key,
      title: t(language, `details.nutrients.label.${finding.key}`),
      tone: finding.tone,
    }));

    if (product.novaGroup !== null) {
      rows.push({
        detail: t(language, "details.nutrients.nova.detail", {
          group: product.novaGroup,
          label: novaLabel(product.novaGroup, language),
        }),
        icon: "M4 7h16M4 12h16M4 17h16",
        key: "nova",
        level: `NOVA ${product.novaGroup}`,
        nutrient: null,
        title: t(language, "details.nutrients.nova.title"),
        tone: novaTone(product.novaGroup),
      });
    }

    if (product.additiveFacts.length > 0) {
      rows.push(additiveRow(product.additiveFacts, language));
    }

    if (product.organic) {
      rows.push({
        detail: t(language, "details.nutrients.organic.detail"),
        icon: "M12 20c-4-6 0-13 8-15 0 9-3 14-8 15zM12 20c0-3-1-5-4-6",
        key: "organic",
        level: t(language, "details.nutrients.organic.level"),
        nutrient: null,
        title: t(language, "details.nutrients.organic.title"),
        tone: "good",
      });
    }

    return rows;
  }
);
