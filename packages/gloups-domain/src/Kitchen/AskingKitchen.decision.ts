import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { Account } from '../Account/Account.aggregate.ts';
import { reserveQuestion } from '../Account/allowance.ts';
import { mustOwn, personOf } from '../owned.ts';
import { AskKitchen, KitchenAsked, KitchenRunStarted, RecipeNotFound } from './AskKitchen.command.ts';
import { BatchNotFound } from './BatchNotFound.rejection.ts';
import { Cooking } from './Cooking.aggregate.ts';
import type { Slot } from './CookingSession.ts';
import { KitchenRun } from './KitchenRun.aggregate.ts';
import { isKitchenRunId, questionOf } from './KitchenRun.id.ts';
import type { Wish } from './Wish.ts';

const isSameSlot = (one: Slot, other: Slot) => one.date === other.date && one.mealType === other.mealType;

/** A moment named twice is one to fill once. */
function tidied(wish: Wish): Wish {
  return wish._tag === 'Week' || wish._tag === 'Batch'
    ? { ...wish, slots: Arr.dedupeWith(wish.slots, isSameSlot) }
    : wish;
}

/** A run and the question it costs are recorded together, or neither is. */
export class AskingKitchen extends Domain.Decision(AskKitchen, {
  reads: { run: KitchenRun, cooking: Cooking, account: Account },
  keyOf: ({ run }) => ({ run, cooking: personOf(run), account: personOf(run) }),
  decide: Effect.fn(function* ({ account, cooking, run }, command, { now }) {
    yield* mustOwn(command.run, isKitchenRunId);
    const { language, wish } = command;
    const runId = questionOf(command.run);
    // The phone names it: asked for again, it is the same run, and never a free one.
    if (run.state.status !== 'unasked' || Arr.contains(account.state.questions.ids, runId)) return [];
    if (wish._tag === 'Dish') {
      const { draft } = cooking.state;
      if (draft === null || draft.id !== wish.batchId) return yield* BatchNotFound.make();
      if (wish.index >= draft.recipes.length) return yield* RecipeNotFound.make();
    }
    const reserved = yield* reserveQuestion({ account: account.state, runId, now });
    return [
      ...Arr.map(reserved, (event) => account.record(event)),
      cooking.record(KitchenRunStarted.make({ run: command.run })),
      run.record(KitchenAsked.make({ wish: tidied(wish), language })),
    ];
  }),
}) {}
