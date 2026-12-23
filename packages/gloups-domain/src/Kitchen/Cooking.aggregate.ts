import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { isPersonId, mustOwn } from '../owned.ts';
import { PersonId } from '../Person.id.ts';
import { dealBoxes, replaceDish, withoutStraySteps } from '../rules/batch.ts';
import { KitchenRunStarted } from './AskKitchen.command.ts';
import { BatchNotFound } from './BatchNotFound.rejection.ts';
import { BatchCalledOff, CallOffBatch } from './CallOffBatch.command.ts';
import { BatchConfirmed, ConfirmBatch } from './ConfirmBatch.command.ts';
import { CookingState, foldCooking, nothingCooking } from './Cooking.state.ts';
import { BatchDrafted, DraftBatch } from './DraftBatch.command.ts';
import { RedraftDish } from './RedraftDish.command.ts';

/** The cooking session of one person: what is proposed, then what they said yes to. */
export class Cooking extends Domain.Aggregate('Cooking', {
  id: PersonId,
  state: CookingState,
  initial: nothingCooking,
  commands: [DraftBatch, RedraftDish, ConfirmBatch, CallOffBatch],
  events: [KitchenRunStarted],
  keyOf: (command) => command.person,
  decide: {
    DraftBatch: (_, { batchId, minutes, plan, request }) => {
      const dishes = withoutStraySteps(plan);
      const boxes = dealBoxes({ ...request, recipes: dishes.recipes });
      return [BatchDrafted.make({ batch: { id: batchId, writtenBy: batchId, ...request, minutes, ...dishes, boxes } })];
    },
    RedraftDish: ({ draft }, { batchId, dish, index, writtenBy }) => {
      if (draft === null || draft.id !== batchId) return [];
      const dishes = replaceDish({ plan: draft, index, dish: withoutStraySteps(dish) });
      if (dishes === null) return [];
      const boxes = dealBoxes({ recipes: dishes.recipes, slots: draft.slots, cookDate: draft.cookDate });
      const { draftedAt: _drafted, ...batch } = draft;
      return [BatchDrafted.make({ batch: { ...batch, ...dishes, boxes, writtenBy } })];
    },
    ConfirmBatch: Effect.fn(function* ({ current, draft }, { batchId, language, person }) {
      yield* mustOwn(person, isPersonId);
      // Said twice, the boxes are placed once.
      if (current !== null && current.id === batchId) return [];
      if (draft === null || draft.id !== batchId) return yield* BatchNotFound.make();
      const { draftedAt: _drafted, ...batch } = draft;
      return [BatchConfirmed.make({ batch, language })];
    }),
    CallOffBatch: Effect.fn(function* ({ current, draft }, { batchId, person }) {
      yield* mustOwn(person, isPersonId);
      if (draft !== null && draft.id === batchId) return [BatchCalledOff.make({ batchId, dates: [] })];
      if (current === null || current.id !== batchId) return yield* BatchNotFound.make();
      return [BatchCalledOff.make({ batchId, dates: Arr.dedupe(Arr.map(current.boxes, (box) => box.date)) })];
    }),
  },
  evolve: foldCooking,
}) {}
