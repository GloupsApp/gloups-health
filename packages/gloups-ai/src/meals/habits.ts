import type { Habit } from '@gloups/domain/rules/habits';
import * as Arr from 'effect/Array';

/** Their usual meals, with the values they already accepted, as the model reads them. */
export function describeHabits(habits: readonly Habit[]): string {
  return Arr.join(
    Arr.map(habits, ({ items, times, title }) => {
      const lines = Arr.map(
        items,
        (item) =>
          `  - ${item.name}: ${item.quantity} ${item.unit}, ${item.kcal} kcal, ` +
          `${item.proteinG} g de protéines, ${item.carbG} g de glucides, ` +
          `${item.fatG} g de lipides, ${item.fiberG} g de fibres`,
      );
      return `- ${title}${times > 1 ? ` (${times} fois)` : ''}:\n${Arr.join(lines, '\n')}`;
    }),
    '\n',
  );
}
