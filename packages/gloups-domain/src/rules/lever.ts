import * as Arr from 'effect/Array';
import { dual } from 'effect/Function';
import * as Schema from 'effect/Schema';

import { addDays } from './calendar.ts';
import type { DayPoint } from './progress.ts';

/** What a lever measures, each readable from a day as the journal records it. */
export const LeverKind = Schema.Literals(['protein', 'fiber', 'budget', 'logged']);
export type LeverKind = typeof LeverKind.Type;

/** The one habit the coach and the person work on for a week, Monday to Sunday. */
export const Lever = Schema.Struct({
  /** Its Monday, YYYY-MM-DD. */
  weekOf: Schema.String,
  /** Short, in her words: "25 g de protéines au petit-déj". */
  title: Schema.String,
  kind: LeverKind,
  /** Grams for protein and fiber, a margin in kcal over the budget, unused for logged. */
  target: Schema.Finite,
});
export type Lever = typeof Lever.Type;

export type LeverDay = 'kept' | 'missed' | 'ahead';

/**
 * The lever's week, day by day. Today counts once it is kept and stays ahead
 * until then: a day still being eaten has not missed anything yet.
 */
export const leverWeek: {
  (days: readonly DayPoint[], today: string): (lever: Lever) => LeverDay[];
  (lever: Lever, days: readonly DayPoint[], today: string): LeverDay[];
} = dual(3, (lever: Lever, days: readonly DayPoint[], today: string): LeverDay[] => {
  const byDate = new Map(Arr.map(days, (day) => [day.date, day] as const));
  const week: LeverDay[] = [];

  for (let offset = 0; offset < 7; offset += 1) {
    const date = addDays(lever.weekOf, offset);
    if (date > today) {
      week.push('ahead');
      continue;
    }
    const day = byDate.get(date);
    let kept = false;
    if (day !== undefined && day.logged) {
      switch (lever.kind) {
        case 'protein':
          kept = day.proteinG >= lever.target;
          break;
        case 'fiber':
          kept = day.fiberG >= lever.target;
          break;
        case 'budget':
          kept = day.consumedKcal <= day.budgetKcal + lever.target;
          break;
        case 'logged':
          kept = day.complete;
          break;
      }
    }
    week.push(kept ? 'kept' : date === today ? 'ahead' : 'missed');
  }

  return week;
});
