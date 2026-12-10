import * as Schema from 'effect/Schema';
import type { DayPoint } from './progress';

/** What a lever measures, each readable from a day as the journal records it. */
export const leverKindSchema = Schema.Literals(['protein', 'fiber', 'budget', 'logged']);

/** The one habit the coach and the person work on for a week, Monday to Sunday. */
export const leverSchema = Schema.Struct({
  /** Its Monday, YYYY-MM-DD. */
  weekOf: Schema.String,
  /** Short, in her words: "25 g de protéines au petit-déj". */
  title: Schema.String,
  kind: leverKindSchema,
  /** Grams for protein and fiber, a margin in kcal over the budget, unused for logged. */
  target: Schema.Finite,
});

export type LeverKind = typeof leverKindSchema.Type;
export type Lever = typeof leverSchema.Type;
export type LeverDay = 'kept' | 'missed' | 'ahead';

const DAY_MS = 86_400_000;

/** The Monday of the week a calendar day belongs to. */
export function mondayOf(date: string): string {
  const noon = new Date(`${date}T12:00:00.000Z`);
  return new Date(noon.getTime() - ((noon.getUTCDay() + 6) % 7) * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The lever's week, day by day. Today counts once it is kept and stays ahead
 * until then: a day still being eaten has not missed anything yet.
 */
export function leverWeek(lever: Lever, days: DayPoint[], today: string): LeverDay[] {
  const byDate = new Map(days.map((day) => [day.date, day]));
  const start = new Date(`${lever.weekOf}T12:00:00.000Z`).getTime();
  const week: LeverDay[] = [];

  for (let offset = 0; offset < 7; offset += 1) {
    const date = new Date(start + offset * DAY_MS).toISOString().slice(0, 10);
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
}
