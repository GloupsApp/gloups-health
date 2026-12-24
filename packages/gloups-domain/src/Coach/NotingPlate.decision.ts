import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { Account } from '../Account/Account.aggregate.ts';
import { reserveAnalysis } from '../Account/allowance.ts';
import type { CoachPlate } from '../Ai/CoachVoice.ts';
import { EstimateAsked } from '../Day/AskEstimate.command.ts';
import { Day } from '../Day/Day.aggregate.ts';
import { type DayId, isDayId } from '../Day/Day.id.ts';
import { type DayState, holdsMeal } from '../Day/Day.state.ts';
import { runOf } from '../Day/Reading.ts';
import { mustOwn, personOf } from '../owned.ts';
import type { PersonId } from '../Person.id.ts';
import { CoachTurn } from './CoachTurn.aggregate.ts';
import { NotePlate, PlateNoted } from './NotePlate.command.ts';
import { PlateNotFound } from './PlateNotFound.rejection.ts';
import { isTurnId, plateMealId, plateReadingId, type TurnId } from './Turn.id.ts';

/** The sentence the plate is noted from, in the words the analysis already reads. */
function plateDescription(plate: CoachPlate): string {
  return Arr.join(
    Arr.map(plate.items, (item) => `${item.quantity} de ${item.name}`),
    ', ',
  );
}

function isBeingRead(day: DayState, mealId: string): boolean {
  return Arr.some(day.reading, (one) => one.mealId === mealId && one.failed === null);
}

interface Keys {
  readonly turn: TurnId;
  readonly days: readonly DayId[];
  readonly account: PersonId;
}

/** The plate is read like a meal told in words, and paid for in the same step. */
export class NotingPlate extends Domain.Decision(NotePlate, {
  reads: { turn: CoachTurn, days: Day, account: Account },
  keyOf: ({ day, shown, turn }): Keys => ({
    turn,
    days: Arr.dedupe(shown === null ? [day] : [day, shown]),
    account: personOf(turn),
  }),
  decide: Effect.fn(function* ({ account, days, turn }, { day: dayId, eatenAt, language, turn: id }, { now }) {
    yield* mustOwn(id, isTurnId);
    yield* Effect.forEach(days, (day) => mustOwn(day.id, isDayId), { concurrency: 1, discard: true });
    if (turn.state._tag !== 'Closed' || turn.state.plate === null) return yield* PlateNotFound.make();

    const mealId = plateMealId(id);
    const isThere = Arr.some(days, ({ state }) => holdsMeal({ day: state, mealId }) || isBeingRead(state, mealId));
    // Noted for a day the phone knows nothing of, it may be there.
    const { day: last, noted } = turn.state;
    const isMissed = last !== null && !Arr.some(days, (day) => day.id === last);
    if (isThere || isMissed) return [];

    const readingId = plateReadingId(id, noted);
    const runId = runOf({ day: dayId, readingId });
    const reserved = yield* reserveAnalysis({ account: account.state, runId, now });
    const aim = {
      _tag: 'NewMeal',
      evidence: { _tag: 'Words', text: plateDescription(turn.state.plate), spoken: false },
    } as const;
    return [
      turn.record(PlateNoted.make({ mealId, day: dayId })),
      ...Arr.flatMap(days, (day) =>
        day.id === dayId ? [day.record(EstimateAsked.make({ readingId, mealId, aim, eatenAt, language }))] : [],
      ),
      ...Arr.map(reserved, (event) => account.record(event)),
    ];
  }),
}) {}
