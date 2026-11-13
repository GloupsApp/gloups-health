import type { NutrientFinding, NutrientKey } from "@gloups/contracts";

import { t } from "@/i18n";
import { formatDecimal } from "@/i18n/format";
import type { Product } from "@/store/product";

export interface Row {
  key: string;
  icon: string;
  title: string;
  detail: string;
  level: string;
  tone: "good" | "watch" | "bad";
  /** Nutrient rows open their own page; the derived ones have nothing more to say. */
  nutrient: NutrientKey | null;
}

export const NUTRIENT_ICON: Record<NutrientKey, string> = {
  energy: "M13 3 5 14h6l-1 7 8-11h-6z",
  sugars: "M7 8h10l-1.5 11h-7zM9 8V6h6v2",
  saturatedFat: "M12 3c3.5 4 6 6.5 6 10a6 6 0 0 1-12 0c0-3.5 2.5-6 6-10z",
  fat: "M12 3c3.5 4 6 6.5 6 10a6 6 0 0 1-12 0c0-3.5 2.5-6 6-10z",
  salt: "M9 9h6l1 11H8zM10 9V6h4v3",
  fiber: "M12 21c0-6 3-9 8-10-1 6-4 9-8 10zM12 21c0-6-3-9-8-10 1 6 4 9 8 10z",
  protein: "M6 9a3 3 0 0 1 3-3h6a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h6a3 3 0 0 0 3-3",
};

/** Where the two official marks sit, so a level can be checked rather than believed. */
export const NUTRIENT_SCALE: Record<
  NutrientKey,
  { low: number; high: number; unit: "kcal" | "g" | "energyShare" }
> = {
  energy: { low: 100, high: 400, unit: "kcal" },
  sugars: { low: 5, high: 22.5, unit: "g" },
  saturatedFat: { low: 1.5, high: 5, unit: "g" },
  fat: { low: 3, high: 17.5, unit: "g" },
  salt: { low: 0.3, high: 1.5, unit: "g" },
  fiber: { low: 3, high: 6, unit: "g" },
  protein: { low: 12, high: 20, unit: "energyShare" },
};

const LEVEL_WORD = {
  high: "details.nutrients.level.high",
  moderate: "details.nutrients.level.moderate",
  low: "details.nutrients.level.low",
} as const;

/** NOVA groups 1 to 4, in plain words; anything else reads as processed. */
function novaLabel(group: number): string {
  if (group === 1 || group === 2 || group === 3 || group === 4)
    return t(`details.nutrients.nova.group${group}`);
  return t("details.nutrients.nova.group3");
}

/** A decimal the way the language writes it, never grouped: "2,5" or "2.5". */
function formatValue(finding: NutrientFinding): string {
  const unit = finding.key === "energy" ? "kcal" : "g";
  const rounded = Math.round(finding.value * 10) / 10;
  return t("details.nutrients.value", { value: formatDecimal(rounded), unit });
}

/**
 * What the EFSA says of the additives. An additive whose verdict could not be
 * read is never counted as clear: until every one is read, the row only says
 * what is known and that the rest is unchecked.
 */
function additiveRow(facts: Product["additiveFacts"]): Row {
  const flagged = facts.filter(
    (one) => one.risk === "high" || one.risk === "moderate"
  );
  const unread = facts.filter((one) => one.risk === "unread");
  const named = t("details.nutrients.additives.flagged", {
    count: flagged.length,
    codes: flagged.map((one) => one.code.toUpperCase()).join(", "),
  });

  const unchecked = t("details.nutrients.additives.unchecked", {
    count: unread.length,
  });
  const noneFlagged = t("details.nutrients.additives.noneFlagged");

  let detail = noneFlagged;
  if (flagged.length > 0)
    detail = unread.length > 0 ? `${named}, ${unchecked}` : named;
  else if (unread.length === facts.length)
    detail = t("details.nutrients.additives.allUnchecked", {
      count: facts.length,
    });
  else if (unread.length > 0) detail = `${noneFlagged}, ${unchecked}`;

  return {
    key: "additives",
    icon: "M7 7h10v10H7zM10 4v3M14 4v3M10 17v3M14 17v3",
    title:
      facts.length === 1
        ? t("details.nutrients.additives.titleOne")
        : t("details.nutrients.additives.titleMany", { count: facts.length }),
    detail,
    level: t(
      flagged.length > 0
        ? "details.nutrients.additives.levelWatch"
        : unread.length > 0
          ? "details.nutrients.additives.levelUnchecked"
          : "details.nutrients.additives.levelClear"
    ),
    tone: flagged.length > 0 ? "bad" : unread.length > 0 ? "watch" : "good",
    nutrient: null,
  };
}

/**
 * Every reason to like or avoid this product, in one list: the nutrients the
 * label declares, how far it is from the kitchen, its additives and its label.
 */
export function productRows(product: Product): Row[] {
  const rows: Row[] = product.nutrients.map((finding) => ({
    key: finding.key,
    icon: NUTRIENT_ICON[finding.key],
    title: t(`details.nutrients.label.${finding.key}`),
    detail: formatValue(finding),
    level: t(
      finding.key === "fiber" || finding.key === "protein"
        ? finding.level === "high"
          ? "details.nutrients.level.rich"
          : "details.nutrients.level.source"
        : LEVEL_WORD[finding.level]
    ),
    tone: finding.tone,
    nutrient: finding.key,
  }));

  if (product.novaGroup !== null) {
    rows.push({
      key: "nova",
      icon: "M4 7h16M4 12h16M4 17h16",
      title: t("details.nutrients.nova.title"),
      detail: t("details.nutrients.nova.detail", {
        label: novaLabel(product.novaGroup),
        group: product.novaGroup,
      }),
      level: `NOVA ${product.novaGroup}`,
      tone:
        product.novaGroup >= 4
          ? "watch"
          : product.novaGroup === 3
            ? "watch"
            : "good",
      nutrient: null,
    });
  }

  if (product.additiveFacts.length > 0)
    rows.push(additiveRow(product.additiveFacts));

  if (product.organic) {
    rows.push({
      key: "organic",
      icon: "M12 20c-4-6 0-13 8-15 0 9-3 14-8 15zM12 20c0-3-1-5-4-6",
      title: t("details.nutrients.organic.title"),
      detail: t("details.nutrients.organic.detail"),
      level: t("details.nutrients.organic.level"),
      tone: "good",
      nutrient: null,
    });
  }

  return rows;
}
