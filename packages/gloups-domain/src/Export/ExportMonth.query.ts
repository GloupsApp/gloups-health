import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { CurrentPerson } from '../CurrentPerson.context.ts';
import { Day } from '../Day/Day.aggregate.ts';
import { dayOf } from '../Day/Day.id.ts';
import { monthIdOf } from '../Journal/Month.id.ts';
import { MonthBook } from '../Journal/MonthBook.view.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { ExportedMonth, exportedMonth } from './exported.ts';

/** What whoever asks ate and planned in one month. A month nothing was kept in is empty. */
export class ExportMonth extends Domain.Query(
  'ExportMonth',
  {
    input: { month: Schema.String.check(Schema.isPattern(/^\d{4}-(0[1-9]|1[0-2])$/)) },
    success: ExportedMonth,
    waitsFor: [MonthBook],
    middleware: [Session, Throttle],
  },
  { description: "One month of the person's own meals and plans, to export." },
) {}

export const ExportMonthLive = ExportMonth.toLayer(
  Effect.gen(function* () {
    const books = yield* MonthBook;
    const days = yield* Day;
    return Effect.fn(function* ({ month }) {
      const { personId: person } = yield* CurrentPerson;
      const book = yield* Effect.orDie(books.get(monthIdOf(person, month)));
      // The book holds a meal in one line: its foods are on the day.
      const dates = Option.match(book, { onNone: () => [], onSome: (one) => Arr.map(one.days, ({ date }) => date) });
      const lived = yield* Effect.forEach(
        dates,
        (date) => Effect.map(days.get(dayOf(person, date)), ({ meals, plans }) => ({ date, meals, plans })),
        { concurrency: 10 },
      );
      return exportedMonth(lived);
    });
  }),
);
