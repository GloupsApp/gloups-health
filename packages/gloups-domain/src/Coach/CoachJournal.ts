import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { Body } from '../Body/Body.aggregate.ts';
import { Day } from '../Day/Day.aggregate.ts';
import { dayOf } from '../Day/Day.id.ts';
import type { DayState } from '../Day/Day.state.ts';
import { noHabits } from '../Journal/Habits.state.ts';
import { Habits } from '../Journal/Habits.view.ts';
import { MonthBook } from '../Journal/MonthBook.view.ts';
import { readDays } from '../Journal/read-days.ts';
import type { PersonId } from '../Person.id.ts';
import { timeZoneOf } from '../rules/body.ts';
import { addDays, dayKey } from '../rules/calendar.ts';
import type { JournalDay } from '../rules/journal.ts';
import { totalsOf } from '../rules/meal.ts';

function journalDay(date: string, { fasted, hunger, meals }: DayState): JournalDay {
  return {
    date,
    meals: Arr.map(meals, (meal) => ({ eatenAt: meal.eatenAt, mealType: meal.mealType, ...totalsOf(meal) })),
    hunger,
    fasted,
  };
}

/** What the coach reads of a person's journal for one question, each time as it stands. */
export const makeCoachJournal = Effect.gen(function* () {
  const bodies = yield* Body;
  const days = yield* Day;
  const habits = yield* Habits;
  const books = yield* MonthBook;

  /** `now` is when they asked. */
  return ({ now, person }: { readonly person: PersonId; readonly now: number }) => {
    const day = (date: string) => days.get(Day.ref(dayOf(person, date)));

    /** What is known of their body, and the clock and the day they live on. */
    const body = bodies.get(Body.ref(person)).pipe(
      Effect.map((known) => {
        const timeZone = timeZoneOf(known);
        return { body: known, timeZone, today: dayKey(now, timeZone) };
      }),
    );

    /**
     * This many days, today last. Today comes from the day itself: the books
     * follow it with a delay, and the coach may have just logged a meal.
     */
    const lastDays = Effect.fn('CoachJournal.lastDays')(function* (count: number) {
      const { today } = yield* body;
      const [past, current] = yield* Effect.all(
        [readDays(books, { person, from: addDays(today, 1 - count), to: addDays(today, -1) }), day(today)],
        { concurrency: 'unbounded' },
      );
      return [...past, journalDay(today, current)];
    });

    const knownHabits = habits.get(person).pipe(Effect.orDie, Effect.map(Option.getOrElse(() => noHabits)));

    return { now, person, body, day, lastDays, habits: knownHabits };
  };
});
export type CoachJournal = ReturnType<Effect.Success<typeof makeCoachJournal>>;
