import type { MealType, PlannedIngredient } from '@gloups/contracts';

const WEIGHT = /^(\d+(?:[.,]\d+)?)\s*(kg|kilos?|grammes?|gr|g)\b/i;
const TO_GRAMS: Record<string, number> = { kg: 1000, kilo: 1000, kilos: 1000 };

/**
 * What the plate weighs, from the lines that say a weight. Eggs, spoons and
 * "une pincée" carry none, so the sum is short whenever `exact` is false.
 */
export function plateWeight(ingredients: PlannedIngredient[]): { grams: number; exact: boolean } {
  let grams = 0;
  let exact = true;

  for (const line of ingredients) {
    const match = line.quantity === null ? null : WEIGHT.exec(line.quantity.trim());
    if (match === null) {
      exact = false;
      continue;
    }
    grams += Number(match[1].replace(',', '.')) * (TO_GRAMS[match[2].toLowerCase()] ?? 1);
  }

  return { grams, exact };
}

/** The order a day is read in: the dessert or snack last, after dinner. */
export const DAY_MOMENTS: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

const WEEKDAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric' });

/** The seven days that can be planned, today first, keyed on the phone's calendar. */
export function weekDays(now: Date = new Date()): { date: string; label: string }[] {
  return Array.from({ length: 7 }, (unused, offset) => {
    const day = new Date(now);
    day.setDate(day.getDate() + offset);
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    return { date, label: offset === 0 ? "aujourd'hui" : offset === 1 ? 'demain' : WEEKDAY.format(day) };
  });
}
