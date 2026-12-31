import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import { pipe } from 'effect/Function';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';
import * as Str from 'effect/String';

import { CurrentPerson } from '../CurrentPerson.context.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { monthIdOf, monthOf } from './Month.id.ts';
import { BookDay, type BookMeal, MonthBook } from './MonthBook.view.ts';
import { Shelf } from './Shelf.view.ts';

/** The past days with a meal, latest first, a page at a time. */
export class MealHistory extends Domain.Query(
  'MealHistory',
  {
    /** What a meal or one of its foods is called. Null, or blank, for every day. */
    input: { words: Schema.NullOr(Schema.String.check(Schema.isMaxLength(80))) },
    /** Of each day, only the meals that were found. */
    success: BookDay,
    paged: true,
    waitsFor: [Shelf, MonthBook],
    middleware: [Session, Throttle],
  },
  { description: "The person's own past days and their meals, latest first, searched by the name of a meal or a food." },
) {}

/** What is left of a name once its case, its accents and its ligatures are gone. */
function plain(text: string): string {
  return pipe(
    text,
    Str.normalize('NFD'),
    Str.replace(/[\u0300-\u036f]/g, ''),
    Str.toLowerCase,
    Str.replaceAll('œ', 'oe'),
    Str.replaceAll('æ', 'ae'),
  );
}

function isNamed(meal: BookMeal, wanted: string): boolean {
  return Arr.some([meal.title, ...meal.foods], (name) => Str.includes(wanted)(plain(name)));
}

/** Reads a month at a time and stops once the page is full: no table holds anyone's meals. */
export const MealHistoryLive = MealHistory.toLayer(
  Effect.gen(function* () {
    const shelves = yield* Shelf;
    const books = yield* MonthBook;
    return Effect.fn(function* ({ words }, { after, take }) {
      const { personId } = yield* CurrentPerson;
      const wanted = plain(Str.trim(words ?? ''));

      const shelf = yield* shelves.get(personId).pipe(Effect.orDie);
      const months = Option.match(shelf, { onNone: () => [], onSome: (one) => one.months });
      const found = yield* Stream.fromIterable(months).pipe(
        // The month the page before ended in may hold more.
        Stream.filter((month) => after === undefined || month <= monthOf(after)),
        Stream.mapEffect((month) => books.get(monthIdOf(personId, month)).pipe(Effect.orDie)),
        Stream.map(Option.match({ onNone: () => [], onSome: ({ days }) => days })),
        Stream.flattenIterable,
        Stream.map((day) => ({ ...day, meals: Arr.filter(day.meals, (meal) => isNamed(meal, wanted)) })),
        Stream.filter((day) => (after === undefined || day.date < after) && day.meals.length > 0),
        Stream.take(take + 1),
        Stream.runCollect,
      );

      const entries = Arr.take(found, take);
      const last = found.length > take ? Arr.last(entries) : Option.none();
      return { entries, cursor: Option.match(last, { onNone: () => null, onSome: (day) => day.date }) };
    });
  }),
  { take: { default: 14, max: 60 } },
);
