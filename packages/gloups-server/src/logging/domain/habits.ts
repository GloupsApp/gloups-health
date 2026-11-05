/**
 * What this person eats again and again. Their own past lines go into the
 * prompt so a habit is reproduced with the values they already accepted,
 * instead of being re-estimated from scratch every morning.
 */
export interface PastMeal {
  title: string;
  items: PastItem[];
}

export interface PastItem {
  name: string;
  quantity: number;
  unit: string;
  kcal: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  fiberG: number;
}

export interface Habit extends PastMeal {
  /** How many times this exact meal has been logged. */
  times: number;
}

/** Words that say nothing about what was eaten. */
const NOISE = new Set([
  'une', 'des', 'les', 'avec', 'dans', 'aux', 'pour', 'sur', 'mon', 'mes', 'sans',
  'pris', 'mange', 'mangee', 'mangees', 'manges', 'bien', 'peu', 'plus', 'tres',
  'matin', 'midi', 'soir', 'hier', 'aujourd', 'hui', 'petit', 'grand', 'gros',
  'environ', 'peut', 'etre', 'juste', 'encore', 'fait', 'quelques',
]);

export function significantWords(text: string): Set<string> {
  const words = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3 && !NOISE.has(word));

  return new Set(words);
}

/**
 * The habits worth showing the model for this sentence, most repeated first.
 *
 * A meal counts as the same habit when its title matches word for word, which
 * is how the model titles a repeat of the same dish.
 */
export function matchingHabits(meals: PastMeal[], text: string, limit = 3): Habit[] {
  const asked = significantWords(text);
  if (asked.size === 0) return [];

  const grouped = new Map<string, Habit>();
  for (const meal of meals) {
    const key = [...significantWords(meal.title)].sort().join(' ');
    const seen = grouped.get(key);
    // Meals arrive newest first, so the first one carries the current values.
    if (seen === undefined) grouped.set(key, { ...meal, times: 1 });
    else seen.times += 1;
  }

  const scored = [];
  for (const habit of grouped.values()) {
    // Item names count too: people name the brand they buy as often as the dish.
    const words = significantWords(
      [habit.title, ...habit.items.map((item) => item.name)].join(' '),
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

  return scored
    .sort((a, b) => b.overlap - a.overlap || b.habit.times - a.habit.times)
    .slice(0, limit)
    .map((entry) => entry.habit);
}

/**
 * What this person eats most often, whatever they are logging now. A photo
 * carries no words to match against, so the usual plates travel with it and
 * the model recognises its own past answer instead of guessing again.
 */
export function frequentHabits(meals: PastMeal[], limit = 4): Habit[] {
  const grouped = new Map<string, Habit>();
  for (const meal of meals) {
    const key = [...significantWords(meal.title)].sort().join(' ');
    if (key === '') continue;
    const seen = grouped.get(key);
    // Meals arrive newest first, so the first one carries the current values.
    if (seen === undefined) grouped.set(key, { ...meal, times: 1 });
    else seen.times += 1;
  }

  return [...grouped.values()]
    .filter((habit) => habit.times > 1)
    .sort((a, b) => b.times - a.times)
    .slice(0, limit);
}

export function describeHabits(habits: Habit[]): string {
  return habits
    .map((habit) => {
      const lines = habit.items
        .map(
          (item) =>
            `  - ${item.name}: ${item.quantity} ${item.unit}, ${item.kcal} kcal, ` +
            `${item.proteinG} g de protéines, ${item.carbG} g de glucides, ` +
            `${item.fatG} g de lipides, ${item.fiberG} g de fibres`,
        )
        .join('\n');

      return `- ${habit.title}${habit.times > 1 ? ` (${habit.times} fois)` : ''}:\n${lines}`;
    })
    .join('\n');
}
