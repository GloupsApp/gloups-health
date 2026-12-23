import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { Account } from '../Account/Account.aggregate.ts';
import { reserveAnalysis } from '../Account/allowance.ts';
import type { CoachPlate } from '../Ai/CoachVoice.ts';
import { EstimateAsked } from '../Day/AskEstimate.command.ts';
import { Day } from '../Day/Day.aggregate.ts';
import { isDayId } from '../Day/Day.id.ts';
import { type DayState, holdsMeal } from '../Day/Day.state.ts';
import { runOf } from '../Day/Reading.ts';
import { mustOwn, personOf } from '../owned.ts';
import { CoachTurn } from './CoachTurn.aggregate.ts';
import { NotePlate, PlateNoted } from './NotePlate.command.ts';
import { PlateNotFound } from './PlateNotFound.rejection.ts';
import { isTurnId, plateMealId, plateReadingId } from './Turn.id.ts';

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

/** The plate is read like a meal told in words, and paid for in the same step. */
export class NotingPlate extends Domain.Decision(NotePlate, {
  reads: { turn: CoachTurn, day: Day, account: Account },
  keyOf: ({ day, turn }) => ({ turn, day, account: personOf(turn) }),
  decide: Effect.fn(function* ({ account, day, turn }, { day: dayId, eatenAt, language, turn: id }, { now }) {
    yield* mustOwn(id, isTurnId);
    yield* mustOwn(dayId, isDayId);
    if (turn.state._tag !== 'Closed' || turn.state.plate === null) return yield* PlateNotFound.make();

    const mealId = plateMealId(id);
    if (holdsMeal({ day: day.state, mealId }) || isBeingRead(day.state, mealId)) return [];

    const readingId = plateReadingId(id, turn.state.noted);
    const runId = runOf({ day: dayId, readingId });
    const reserved = yield* reserveAnalysis({ account: account.state, runId, now });
    const aim = {
      _tag: 'NewMeal',
      evidence: { _tag: 'Words', text: plateDescription(turn.state.plate), spoken: false },
    } as const;
    return [
      turn.record(PlateNoted.make({ mealId })),
      day.record(EstimateAsked.make({ readingId, mealId, aim, eatenAt, language })),
      ...Arr.map(reserved, (event) => account.record(event)),
    ];
  }),
}) {}
