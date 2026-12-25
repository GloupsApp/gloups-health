import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { CoachThread } from '../Coach/CoachThread.aggregate.ts';
import { CoachTurn } from '../Coach/CoachTurn.aggregate.ts';
import { CurrentPerson } from '../CurrentPerson.context.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { CoachExchange } from './CoachExchange.view.ts';
import { ExportedExchange, exportedExchange } from './exported.ts';

/** All that whoever asks said to the coach and was answered, oldest turn first, a page of turns at a time. */
export class ExportCoach extends Domain.Query(
  'ExportCoach',
  { success: ExportedExchange, paged: true, waitsFor: [CoachExchange], middleware: [Session, Throttle] },
  { description: "The person's own words with the coach, to export." },
) {}

export const ExportCoachLive = ExportCoach.toLayer(
  Effect.gen(function* () {
    const threads = yield* CoachThread;
    const exchanges = yield* CoachExchange;
    return Effect.fn(function* (_, { after, take }) {
      const { personId } = yield* CurrentPerson;
      const thread = yield* threads.get(personId);
      const turns = Arr.reverse(thread.turns);
      const rest =
        after === undefined
          ? turns
          : Option.match(
              Arr.findFirstIndex(turns, (turn) => turn === after),
              // Cleared since the page before, the thread has nothing after it.
              { onNone: () => [], onSome: (at) => Arr.drop(turns, at + 1) },
            );
      const page = Arr.take(rest, take);
      const read = yield* Effect.forEach(page, (turn) => Effect.orDie(exchanges.get(CoachTurn.ref(turn))), {
        concurrency: 10,
      });
      return {
        entries: Arr.map(Arr.getSomes(read), exportedExchange),
        cursor: rest.length > page.length ? Option.getOrNull(Arr.last(page)) : null,
      };
    });
  }),
  { take: { default: 50, max: 50 } },
);
