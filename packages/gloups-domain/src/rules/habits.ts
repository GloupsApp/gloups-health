import * as Arr from 'effect/Array';
import { dual, pipe } from 'effect/Function';
import * as Str from 'effect/String';

/**
 * What this person eats again and again. Their own past lines go into the
 * prompt so a habit is reproduced with the values they already accepted,
 * instead of being re-estimated from scratch every morning.
 */
export interface PastMeal {
  readonly title: string;
  readonly items: readonly PastItem[];
}

export interface PastItem {
  readonly name: string;
  readonly quantity: number;
  readonly unit: string;
  readonly kcal: number;
  readonly proteinG: number;
  readonly carbG: number;
  readonly fatG: number;
  readonly fiberG: number;
}

export interface Habit extends PastMeal {
  /** How many times this exact meal has been logged. */
  readonly times: number;
}

/** Words that say nothing about what was eaten. */
const NOISE = new Set([
  'une', 'des', 'les', 'avec', 'dans', 'aux', 'pour', 'sur', 'mon', 'mes', 'sans',
  'pris', 'mange', 'mangee', 'mangees', 'manges', 'bien', 'peu', 'plus', 'tres',
  'matin', 'midi', 'soir', 'hier', 'aujourd', 'hui', 'petit', 'grand', 'gros',
  'environ', 'peut', 'etre', 'juste', 'encore', 'fait', 'quelques',
]);

export function significantWords(text: string): Set<string> {
  const words = pipe(
    text,
    Str.normalize('NFD'),
    Str.replace(/[\u0300-\u036f]/g, ''),
    Str.toLowerCase,
    Str.split(/[^a-z0-9]+/),
    Arr.filter((word) => word.length >= 3 && !NOISE.has(word)),
  );

  return new Set(words);
}

/** Each meal once, under the words of its title. They come newest first, so the first one carries the current values. */
function byTitle(meals: readonly PastMeal[]): Map<string, Habit> {
  const grouped = new Map<string, Habit>();
  for (const meal of meals) {
    const key = Arr.join([...significantWords(meal.title)].sort(), ' ');
    const seen = grouped.get(key);
    grouped.set(key, seen === undefined ? { ...meal, times: 1 } : { ...seen, times: seen.times + 1 });
  }
  return grouped;
}

/**
 * The habits worth showing the model for this sentence, most repeated first.
 *
 * A meal counts as the same habit when its title matches word for word, which
 * is how the model titles a repeat of the same dish.
 */
export const matchingHabits: {
  (text: string, limit?: number): (meals: readonly PastMeal[]) => Habit[];
  (meals: readonly PastMeal[], text: string, limit?: number): Habit[];
} = dual((args) => Arr.isArray(args[0]), (meals: readonly PastMeal[], text: string, limit = 3): Habit[] => {
  const asked = significantWords(text);
  if (asked.size === 0) return [];

  const scored = [];
  for (const habit of byTitle(meals).values()) {
    // Item names count too: people name the brand they buy as often as the dish.
    const words = significantWords(
      Arr.join([habit.title, ...Arr.map(habit.items, (item) => item.name)], ' '),
    );
    let overlap = 0;
    for (const word of words) {
      if (asked.has(word)) overlap += 1;
    }

    // One word in common is enough to be worth showing, but it has to cover
    // most of what was asked: "chocolat chaud" must not match "pain au chocolat".
    if (overlap === 0 || overlap < Math.min(asked.size, 2)) continue;
    scored.push({ habit, overlap });
  }

  return Arr.map(
    scored.sort((a, b) => b.overlap - a.overlap || b.habit.times - a.habit.times).slice(0, limit),
    (entry) => entry.habit,
  );
});

/**
 * What this person eats most often, whatever they are logging now. A photo
 * carries no words to match against, so the usual plates travel with it and
 * the model recognises its own past answer instead of guessing again.
 */
export const frequentHabits: {
  (limit?: number): (meals: readonly PastMeal[]) => Habit[];
  (meals: readonly PastMeal[], limit?: number): Habit[];
} = dual((args) => Arr.isArray(args[0]), (meals: readonly PastMeal[], limit = 4): Habit[] => {
  const grouped = byTitle(meals);
  // Titles that say nothing of the food have nothing in common.
  grouped.delete('');
  return Arr.filter([...grouped.values()], (habit) => habit.times > 1)
    .sort((a, b) => b.times - a.times)
    .slice(0, limit);
});

export interface FrequentMeal {
  /** The most recent instance, the one a repeat copies. */
  readonly id: string;
  readonly title: string;
  readonly totalKcal: number;
  readonly times: number;
}

type RecentMeal = Omit<FrequentMeal, 'times'>;

/** What this person eats again and again, from their recent meals, newest first. */
export const frequentMeals: {
  (limit: number): (recent: readonly RecentMeal[]) => FrequentMeal[];
  (recent: readonly RecentMeal[], limit: number): FrequentMeal[];
} = dual(2, (recent: readonly RecentMeal[], limit: number): FrequentMeal[] => {
  const grouped = new Map<string, FrequentMeal>();
  for (const { id, title, totalKcal } of recent) {
    const key = Str.replace(Str.toLowerCase(title), /[^a-z0-9]+/g, '');
    const seen = grouped.get(key);
    // Newest first, so the first one carries the id worth repeating.
    grouped.set(key, seen === undefined ? { id, title, totalKcal, times: 1 } : { ...seen, times: seen.times + 1 });
  }

  return Arr.filter([...grouped.values()], (meal) => meal.times > 1)
    .sort((a, b) => b.times - a.times)
    .slice(0, limit);
});
