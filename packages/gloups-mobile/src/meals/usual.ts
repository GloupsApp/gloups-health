import type { PastDayMeal } from "@gloups/domain/Journal/Habits.state";
import {
  byUse,
  type PinnedFavorite,
} from "@gloups/domain/Kitchen/Favorites.state";
import { favoriteKcal } from "@gloups/domain/rules/favorite";
import { frequentMeals } from "@gloups/domain/rules/habits";
import type { Language } from "@gloups/domain/rules/language";
import {
  declared,
  Food,
  MealSource,
  totalsOf,
} from "@gloups/domain/rules/meal";
import { productPortion, type ProductView } from "@gloups/domain/rules/product";
import { formatPortion } from "@gloups/domain/rules/units";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Struct from "effect/Struct";

import type { RowHabit } from "#cards/HabitRow";
import { t } from "#i18n/index";

/** Foods that are known already, for a meal that needs no model. */
export const Known = Schema.Struct({
  title: Schema.String,
  items: Schema.Array(Food),
  source: MealSource,
  spread: Schema.Finite,
  /** The favourite they come from, and how often it had been used. */
  favorite: Schema.NullOr(
    Schema.Struct({ id: Schema.String, uses: Schema.Int })
  ),
});
export type Known = typeof Known.Type;

/** A meal to log again as it is: its photos and its name stay with it. */
export const again = ({
  items,
  source,
  spread,
  title,
}: Pick<PastDayMeal, "items" | "source" | "spread" | "title">): Known => ({
  favorite: null,
  items: Arr.map(items, Struct.omit(["id", "unscaled"])),
  source,
  spread,
  title,
});

/** A favourite, whose figures the person kept. */
export const ofFavorite = ({
  id,
  items,
  title,
  uses,
}: PinnedFavorite): Known => ({
  favorite: { id, uses },
  items: Arr.map(items, declared),
  source: "manual",
  spread: 0,
  title,
});

/** The longest name a meal and its foods take. */
const NAME = 200;

/** So much of a packaged product. */
export const ofProduct = ({
  grams,
  product,
}: {
  readonly product: ProductView;
  readonly grams: number;
}): Known => {
  const food = productPortion(product, grams);

  return {
    favorite: null,
    items: [{ ...food, name: Str.slice(food.name, 0, NAME) }],
    source: "barcode",
    spread: 0,
    title: Str.slice(product.name, 0, NAME),
  };
};

/** What this person logs again and again, and what a press on it logs. */
export interface Usual extends RowHabit {
  readonly known: Known;
}

/** More than four that nobody pinned would hide what was. */
const FREQUENT = 4;

const titleKey = (title: string) =>
  Str.replaceAll(Str.toLowerCase(title), /[^a-z0-9]+/gu, "");

/** A food reads as its portion, a meal as how many foods it holds. */
const detailOf = (
  { items, kind }: PinnedFavorite,
  language: Language
): string => {
  const [first] = items;

  if (kind === "food" && first !== undefined) {
    const { grams, quantity, unit } = first.portion;

    return formatPortion(quantity, unit, grams, language);
  }

  return t(
    language,
    items.length === 1 ? "home.habits.foodsOne" : "home.habits.foodsMany",
    { n: items.length }
  );
};

/** The favourites, then the meals that come back without being one. */
export const usuals = ({
  favorites,
  language,
  meals,
}: {
  readonly favorites: readonly PinnedFavorite[];
  /** Newest first. */
  readonly meals: readonly PastDayMeal[];
  readonly language: Language;
}): Usual[] => {
  const pinned = Arr.map(byUse(favorites), (favorite): Usual => ({
    detail: detailOf(favorite, language),
    favorite: true,
    id: favorite.id,
    known: ofFavorite(favorite),
    title: favorite.title,
    totalKcal: favoriteKcal(favorite.items),
  }));
  const known = new Set(Arr.map(pinned, ({ title }) => titleKey(title)));
  const frequent = frequentMeals(
    Arr.map(meals, (meal) => ({ ...meal, ...totalsOf(meal) })),
    FREQUENT
  );

  return [
    ...pinned,
    ...Arr.flatMap(frequent, ({ id, times, title, totalKcal }) =>
      known.has(titleKey(title))
        ? []
        : Option.match(
            Arr.findFirst(meals, (meal) => meal.id === id),
            {
              onNone: () => [],
              onSome: (meal): Usual[] => [
                {
                  detail: t(language, "home.habits.times", { count: times }),
                  favorite: false,
                  id,
                  known: again(meal),
                  title,
                  totalKcal,
                },
              ],
            }
          )
    ),
  ];
};
