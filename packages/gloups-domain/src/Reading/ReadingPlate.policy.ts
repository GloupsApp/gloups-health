import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import type * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import { identity } from 'effect/Function';
import * as Option from 'effect/Option';
import * as Schedule from 'effect/Schedule';
import * as Schema from 'effect/Schema';

import { EstimateAsked } from '../Day/AskEstimate.command.ts';
import { Day } from '../Day/Day.aggregate.ts';
import type { DayState } from '../Day/Day.state.ts';
import { ExpireEstimate } from '../Day/ExpireEstimate.command.ts';
import { FailEstimate } from '../Day/FailEstimate.command.ts';
import { runOf } from '../Day/Reading.ts';
import { RecordEstimate } from '../Day/RecordEstimate.command.ts';
import { RestartReading } from '../Day/RestartReading.command.ts';
import { SpotFood } from '../Day/SpotFood.command.ts';
import { makeReadPlate, type Said } from './read-plate.ts';

/**
 * Has the model read what a person told of a meal, and writes on the day what
 * it says, food by food. One queue a reading, so two plates are read at once.
 */
export class ReadingPlate extends Domain.Policy('ReadingPlate', {
  from: Day,
  on: [EstimateAsked],
  key: Schema.String,
  keyOf: { EstimateAsked: ({ event, source }) => runOf({ day: source.id, readingId: event.readingId }) },
}) {}

/** A run that dies is delivered again without end, and the model is paid each time. */
const MAX_RUNS = 2;

function openReading(day: DayState, readingId: string) {
  return Option.getOrNull(Arr.findFirst(day.reading, (one) => one.id === readingId && one.failed === null));
}

/** The policy, and how long a person waits before a silent model counts as away. */
export function readingPlate(deadline: Duration.Input) {
  return ReadingPlate.toLayer(
    Effect.gen(function* () {
      const days = yield* Day;
      const readPlate = yield* makeReadPlate;

      return Effect.fn(function* ({ envelope, event, source: { id: day } }) {
        const { mealId, readingId } = event;
        const before = yield* days.get(day);
        const reading = openReading(before, readingId);
        if (reading === null) return;

        // Named after the reading: a second run leaves the wait as it is, and the same name asked again starts another.
        const expiry = ExpireEstimate.make({ day, readingId });
        yield* days.schedule(expiry, { after: deadline, commandId: `${readingId}:deadline` });
        if (reading.attempt >= MAX_RUNS) {
          yield* days.send(expiry);
          return;
        }

        const attempt = reading.attempt + 1;
        const run = { day, readingId, attempt };
        let sent = 0;
        // Named after the run: a model never writes the same twice, and a name goes with one input for good.
        const write = (command: RestartReading | SpotFood | RecordEstimate | FailEstimate) =>
          Effect.suspend(() => {
            sent += 1;
            return days.send(command, { commandId: `ReadingPlate:${envelope.seq}:${attempt}:${sent}` });
          }).pipe(Effect.catchTag('CommandIdReused', Effect.die), Effect.asVoid);
        const said: Said = {
          restarted: write(RestartReading.make(run)),
          spotted: (food) => write(SpotFood.make({ ...run, food })),
          read: (answer) => write(RecordEstimate.make({ ...run, ...answer })),
          failed: (reason) => write(FailEstimate.make({ ...run, reason })),
        };

        yield* said.restarted;
        const meal = Option.getOrNull(Arr.findFirst(before.meals, (one) => one.id === mealId));
        const read = readPlate({ day, event, meal, said }).pipe(
          Effect.catchTag('AiFailure', ({ code }) =>
            said.failed(code === 'ai_unreadable' ? 'unreadable' : 'unavailable'),
          ),
        );
        // A model thinking in silence writes nothing the day could ignore. So the day is looked at too, and
        // the call ends with the reading: its meal removed, its deadline passed, or another run begun.
        const overtaken = days.get(day).pipe(
          Effect.map((now) => openReading(now, readingId)?.attempt === attempt),
          Effect.repeat({ while: identity<boolean>, schedule: Schedule.spaced('1 second') }),
        );
        yield* Effect.raceFirst(read, overtaken);
      });
    }),
  );
}

export const ReadingPlateLive = readingPlate('5 minutes');
