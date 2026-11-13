import { normalise } from "@gloups/contracts";
import type { ShoppingItem } from "@gloups/contracts";

import { formatDecimal } from "@/i18n/format";

/** One line on the list, standing for every item of the same thing. */
export interface ShoppingLine {
  key: string;
  name: string;
  quantity: string | null;
  usedFor: string | null;
  alternative: string | null;
  /** Ticked only once every item behind it is. */
  checked: boolean;
  /** Needed for tonight's dinner. */
  tonight: boolean;
  ids: string[];
}

const QUANTITY =
  /^(?<amount>\d+(?:[.,]\d+)?)\s*(?<unit>kg|kilograms?|kilos?|grams?|g|l|cl|ml|millilit(?:er|re)s?|lit(?:er|re)s?)?\b\s*(?<rest>.*)$/iu;

const UNITS = ["cl", "g", "kg", "l", "ml"] as const;

type Unit = (typeof UNITS)[number];

const isUnit = (value: string): value is Unit =>
  UNITS.some((unit) => unit === value);

/** Each unit as its base and how many of the base it holds. */
const TO_BASE = {
  cl: ["ml", 10],
  g: ["g", 1],
  kg: ["g", 1000],
  l: ["ml", 1000],
  ml: ["ml", 1],
} as const satisfies Record<Unit, readonly ["g" | "ml", number]>;

/** "Grams", "kilos" and "litres" are the short units written out, in English. */
const unitCode = (unit: string | undefined): Unit | undefined => {
  if (unit === undefined) {
    return undefined;
  }

  const lower = unit.toLowerCase();

  if (lower.startsWith("kilo")) {
    return "kg";
  }

  if (lower.startsWith("gram")) {
    return "g";
  }

  if (lower.startsWith("milli")) {
    return "ml";
  }

  if (lower.startsWith("lit")) {
    return "l";
  }

  // The pattern only lets the short units through otherwise.
  return isUnit(lower) ? lower : undefined;
};

/** A quantity read from a line: "0,5 kg", or "2 filets" with no unit. */
interface Quantity {
  amount: number;
  unit: Unit | undefined;
  /** What follows the number when there is no unit: "filets". */
  rest: string;
}

const parseQuantity = (text: string): Quantity | null => {
  const groups = QUANTITY.exec(text.trim())?.groups;

  if (groups === undefined) {
    return null;
  }

  return {
    amount: Number((groups["amount"] ?? "").replace(",", ".")),
    rest: groups["rest"] ?? "",
    unit: unitCode(groups["unit"]),
  };
};

/**
 * A word without its plural. French drops an "s" or an "x"; English also
 * writes "tomatoes", "peaches" and "berries", whose singular is not the
 * plural less its "s". The English endings are folded the same way on both
 * forms, so "pêche" and "pêches" still meet.
 */
const singular = (word: string, ending: RegExp): string =>
  word
    .replace(ending, "")
    .replace(/(?<stem>ch|sh|o)e$/u, "$<stem>")
    .replace(/ie$/u, "y");

const format = (value: number): string =>
  formatDecimal(Math.round(value * 10) / 10);

/**
 * "300 g" and "0,5 kg" add up to "800 g", "2 filets" and "1 filet" to "3
 * filets"; anything that does not share a unit is kept side by side.
 */
const addQuantities = (quantities: string[]): string | null => {
  if (quantities.length === 0) {
    return null;
  }

  if (quantities.length === 1) {
    return quantities[0];
  }

  const parsed = quantities.flatMap((text) => {
    const quantity = parseQuantity(text);

    return quantity === null ? [] : [quantity];
  });

  if (parsed.length === quantities.length) {
    const units = parsed.map(({ rest, unit }) =>
      unit === undefined
        ? normalise(rest)
            .trim()
            .split(" ")
            .map((word) => singular(word, /s$/u))
            .join(" ")
        : TO_BASE[unit][0]
    );

    if (units.every((unit) => unit === units[0])) {
      let total = 0;

      for (const { amount, unit } of parsed) {
        total += unit === undefined ? amount : amount * TO_BASE[unit][1];
      }

      const [first] = parsed;

      if (first.unit === undefined) {
        return `${format(total)} ${first.rest}`.trim();
      }

      const [base] = units;

      if (total >= 1000) {
        return `${format(total / 1000)} ${base === "g" ? "kg" : "l"}`;
      }

      return `${format(total)} ${base}`;
    }
  }

  return quantities.join(" + ");
};

/** Singular and plural, case and accents aside: "Oignons" and "oignon", "tomatoes" and "tomato" are one line. */
const keyOf = (name: string): string =>
  normalise(name)
    .trim()
    .split(" ")
    .map((word) => singular(word, /[sx]$/u))
    .join(" ");

export const mergeLines = (
  items: ShoppingItem[],
  today: string
): ShoppingLine[] => {
  const groups = new Map<string, ShoppingItem[]>();

  for (const item of items) {
    const key = keyOf(item.name);
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }

  return [...groups].map(([key, group]) => {
    const waiting = group.filter((item) => !item.checked);
    const counted = waiting.length > 0 ? waiting : group;

    const uses = [
      ...new Set(
        group.flatMap((item) =>
          item.usedFor === null ? [] : item.usedFor.split(", ")
        )
      ),
    ];

    return {
      alternative:
        group.find((item) => item.alternative !== null)?.alternative ?? null,
      checked: waiting.length === 0,
      ids: group.map((item) => item.id),
      key,
      name: group[0].name,
      quantity: addQuantities(
        counted.flatMap((item) =>
          item.quantity === null ? [] : [item.quantity]
        )
      ),
      tonight: group.some((item) => item.plannedDate === today),
      usedFor: uses.length === 0 ? null : uses.join(", "),
    };
  });
};
