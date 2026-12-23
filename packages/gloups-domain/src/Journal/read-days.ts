import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import type { PersonId } from '../Person.id.ts';
import { addDays, daysBetween } from '../rules/calendar.ts';
import { monthIdOf, monthOf } from './Month.id.ts';
import type { BookDay, MonthBook } from './MonthBook.view.ts';

/** The days a person has from one date to another, both included, whichever months they are in. */
export const readDays = Effect.fn('readDays')(function* (
  books: MonthBook['Service'],
  { from, person, to }: { readonly person: PersonId; readonly from: string; readonly to: string },
) {
  const dates = Arr.makeBy(daysBetween(from, to) + 1, (offset) => addDays(from, offset));
  const read = yield* Effect.forEach(
    Arr.dedupe(Arr.map(dates, monthOf)),
    (month) => books.get(monthIdOf(person, month)).pipe(Effect.orDie),
    { concurrency: 'unbounded' },
  );
  const days: BookDay[] = Arr.flatMap(Arr.getSomes(read), (book) => [...book.days]);
  return Arr.filter(days, ({ date }) => date >= from && date <= to);
});
