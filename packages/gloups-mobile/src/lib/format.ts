import type { MealType } from '@gloups/contracts';

const NARROW_NO_BREAK_SPACE = ' ';
const MINUS_SIGN = '−';

const MEAL_TYPE_LABEL: Record<MealType, string> = {
  breakfast: 'Petit-déjeuner',
  lunch: 'Déjeuner',
  dinner: 'Dîner',
  snack: 'Collation',
};

export function formatKcal(value: number): string {
  'worklet';
  const grouped = String(Math.abs(Math.round(value))).replace(
    /\B(?=(\d{3})+(?!\d))/g,
    NARROW_NO_BREAK_SPACE,
  );
  return value < 0 ? `${MINUS_SIGN}${grouped}` : grouped;
}

export function formatGrams(value: number): string {
  'worklet';
  return `${Math.round(value)}\u00a0g`;
}

export function formatCalories(value: number): string {
  'worklet';
  return `${formatKcal(value)}\u00a0cal`;
}

export function formatMealType(type: MealType): string {
  return MEAL_TYPE_LABEL[type];
}

/** "8 h 10", with no-break spaces so the hour never wraps away from its minutes. */
export function formatTime(date: Date): string {
  return `${date.getHours()}\u00a0h\u00a0${String(date.getMinutes()).padStart(2, '0')}`;
}
