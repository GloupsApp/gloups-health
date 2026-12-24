// The list as it is read in a shop: one line for each thing, aisle by aisle.
import type { ShoppingItem } from "@gloups/domain/Kitchen/ShoppingItem";
import { aisleFor, AISLES, normalise } from "@gloups/domain/rules/aisle";
import type { Aisle } from "@gloups/domain/rules/aisle";
import type { Language } from "@gloups/domain/rules/language";
import * as Arr from "effect/Array";
import { pipe } from "effect/Function";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

import { formatDecimal } from "#i18n/format";
import { t } from "#i18n/index";

/** One line on the list, standing for every item of the same thing. */
export interface ShoppingLine {
  readonly key: string;
  readonly name: string;
  readonly quantity: string | null;
  readonly usedFor: string | null;
  readonly alternative: string | null;
  /** Ticked only once every item behind it is. */
  readonly checked: boolean;
  /** Needed for a meal of today. */
  readonly tonight: boolean;
  readonly ids: readonly string[];
}

const QUANTITY =
  /^(?<amount>\d+(?:[.,]\d+)?)\s*(?<unit>kg|kilograms?|kilos?|grams?|g|l|cl|ml|millilit(?:er|re)s?|lit(?:er|re)s?)?\b\s*(?<rest>.*)$/iu;

type Base = "g" | "ml";

/** Each unit as its base and how many of the base it holds, by how it starts: the longest first. */
const UNITS: readonly (readonly [string, Base, number])[] = [
  ["milli", "ml", 1],
  ["kilo", "g", 1000],
  ["kg", "g", 1000],
  ["cl", "ml", 10],
  ["ml", "ml", 1],
  ["g", "g", 1],
  ["l", "ml", 1000],
];

/** A quantity read from a line: "0,5 kg", or "2 filets" with no unit. */
interface Quantity {
  readonly amount: number;
  /** Null for what is counted. */
  readonly base: Base | null;
  /** What follows the number: "filets". */
  readonly rest: string;
}

const readQuantity = (text: string): Option.Option<Quantity> => {
  const groups = QUANTITY.exec(Str.trim(text))?.groups;

  if (groups === undefined) {
    return Option.none();
  }

  const amount = Number(Str.replace(groups["amount"] ?? "", ",", "."));
  const rest = groups["rest"] ?? "";
  const said = Str.toLowerCase(groups["unit"] ?? "");
  const unit = Arr.findFirst(
    UNITS,
    ([start]) => said !== "" && Str.startsWith(said, start)
  );

  return unit.pipe(
    Option.map(([, base, holds]) => ({ amount: amount * holds, base, rest })),
    Option.orElseSome(() => ({ amount, base: null, rest }))
  );
};

/**
 * A word without its plural. French drops an "s" or an "x"; English also
 * writes "tomatoes", "peaches" and "berries", whose singular is not the
 * plural less its "s". The English endings are folded the same way on both
 * forms, so "pêche" and "pêches" still meet.
 */
const singular =
  (ending: RegExp) =>
  (word: string): string =>
    pipe(
      word,
      Str.replace(ending, ""),
      Str.replace(/(?<stem>ch|sh|o)e$/u, "$<stem>"),
      Str.replace(/ie$/u, "y")
    );

/** Case, accents and the plural of each word aside. */
const folded = (text: string, ending: RegExp): string =>
  Arr.join(
    Arr.map(Str.split(Str.trim(normalise(text)), " "), singular(ending)),
    " "
  );

/** What a quantity counts: only the same things add up. */
const kindOf = ({ base, rest }: Quantity): string =>
  base ?? folded(rest, /s$/u);

/**
 * "300 g" and "0,5 kg" add up to "800 g", "2 filets" and "1 filet" to "3
 * filets"; anything that does not share a unit is kept side by side.
 */
const sumOf = (
  quantities: readonly string[],
  language: Language
): string | null => {
  const [first] = quantities;

  if (first === undefined || quantities.length === 1) {
    return first ?? null;
  }

  const sideBySide = Arr.join(quantities, " + ");
  const read = Option.all(Arr.map(quantities, readQuantity));

  if (Option.isNone(read)) {
    return sideBySide;
  }

  const [one, ...others] = read.value;

  if (
    one === undefined ||
    Arr.some(others, (other) => kindOf(other) !== kindOf(one))
  ) {
    return sideBySide;
  }

  const total = Num.sumAll(Arr.map(read.value, ({ amount }) => amount));
  const written = (value: number) =>
    formatDecimal(Num.round(value, 1), language);

  if (one.base === null) {
    return Str.trim(`${written(total)} ${one.rest}`);
  }

  return total >= 1000
    ? `${written(total / 1000)} ${one.base === "g" ? "kg" : "l"}`
    : `${written(total)} ${one.base}`;
};

interface Reader {
  readonly language: Language;
  /** The day the list is read on: what it needs is for tonight. */
  readonly today: string;
}

interface List extends Reader {
  readonly items: readonly ShoppingItem[];
}

/** The dishes an item is for, in a few words. */
export const usesOf = ({
  plannedFor,
  usedFor,
}: Pick<ShoppingItem, "plannedFor" | "usedFor">): string | null =>
  usedFor ?? plannedFor?.title ?? null;

/** The same thing bought for several dishes is one line, quantities added. */
export const mergeLines = ({
  items,
  language,
  today,
}: List): readonly ShoppingLine[] => {
  // "Oignons" and "oignon", "tomatoes" and "tomato" are one line.
  const groups = Rec.toEntries(
    Arr.groupBy(items, ({ name }) => `line ${folded(name, /[sx]$/u)}`)
  );

  return Arr.map(groups, ([key, group]) => {
    const waiting = Arr.filter(group, ({ checked }) => !checked);
    const counted = waiting.length > 0 ? waiting : group;
    const uses = Arr.dedupe(
      Arr.flatMap(group, (item) => {
        const use = usesOf(item);

        return use === null ? [] : Str.split(use, ", ");
      })
    );

    return {
      alternative: Arr.findFirst(
        group,
        ({ alternative }) => alternative !== null
      ).pipe(
        Option.map(({ alternative }) => alternative),
        Option.getOrNull
      ),
      checked: waiting.length === 0,
      ids: Arr.map(group, ({ id }) => id),
      key,
      name: group[0].name,
      quantity: sumOf(
        Arr.flatMap(counted, ({ quantity }) =>
          quantity === null ? [] : [quantity]
        ),
        language
      ),
      tonight: Arr.some(group, ({ plannedFor }) => plannedFor?.date === today),
      usedFor: uses.length === 0 ? null : Arr.join(uses, ", "),
    };
  });
};

/** What is ticked sinks to the bottom rather than disappearing. */
export const openFirst = <One extends { readonly checked: boolean }>(
  lines: readonly One[]
): readonly One[] => [
  ...Arr.filter(lines, ({ checked }) => !checked),
  ...Arr.filter(lines, ({ checked }) => checked),
];

export interface AisleLines {
  readonly aisle: Aisle;
  readonly lines: readonly ShoppingLine[];
}

/** Aisle by aisle, in the order the shop is walked. */
export const aislesOf = ({ items, ...reader }: List): readonly AisleLines[] => {
  const groups = Arr.groupBy(items, ({ name }) =>
    aisleFor(name, reader.language)
  );

  return Arr.flatMap(AISLES, (aisle) => {
    const own = groups[aisle];

    return own === undefined
      ? []
      : [
          {
            aisle,
            lines: openFirst(mergeLines({ ...reader, items: own })),
          },
        ];
  });
};

/** A line's name, with how much of it. */
export const nameAndQuantity = ({
  name,
  quantity,
}: Pick<ShoppingLine, "name" | "quantity">): string =>
  quantity === null ? name : `${name}, ${quantity}`;

/** What a line is for, and what to take if the shelf is empty: nothing when neither is known. */
export const aboutLine = ({
  alternative,
  language,
  usedFor,
}: Pick<ShoppingLine, "alternative" | "usedFor"> & {
  readonly language: Language;
}): string =>
  Arr.join(
    [
      ...(usedFor === null
        ? []
        : [t(language, "planning.shopping.usedFor", { dishes: usedFor })]),
      ...(alternative === null
        ? []
        : [t(language, "planning.shopping.alternative", { alternative })]),
    ],
    " · "
  );

/** What is still to buy, as it is sent to someone else. */
export const sharedText = ({
  aisles,
  language,
}: {
  readonly aisles: readonly AisleLines[];
  readonly language: Language;
}): string => {
  const blocks = Arr.flatMap(aisles, ({ aisle, lines }) => {
    const open = Arr.filter(lines, ({ checked }) => !checked);

    return open.length === 0
      ? []
      : [
          Arr.join(
            [
              t(language, `planning.courses.aisles.${aisle}`),
              ...Arr.map(
                open,
                ({ name, quantity }) =>
                  `- ${name}${quantity === null ? "" : ` (${quantity})`}`
              ),
            ],
            "\n"
          ),
        ];
  });

  return Arr.join(
    [t(language, "planning.courses.share.title"), Arr.join(blocks, "\n\n")],
    "\n\n"
  );
};
