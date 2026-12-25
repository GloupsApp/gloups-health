import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { CurrentPerson } from '../CurrentPerson.context.ts';
import { Day } from '../Day/Day.aggregate.ts';
import { dayOf } from '../Day/Day.id.ts';
import { PlanMeal } from '../Day/PlanMeal.command.ts';
import { RemoveBoxes } from '../Day/RemoveBoxes.command.ts';
import type { PersonId } from '../Person.id.ts';
import { boxPlan, usedFor } from '../rules/batch.ts';
import { BatchCalledOff } from './CallOffBatch.command.ts';
import { BatchConfirmed } from './ConfirmBatch.command.ts';
import { Cooking } from './Cooking.aggregate.ts';
import { fittedLines, fittedPlan } from './fitted.ts';
import { ShoppingList } from './ShoppingList.aggregate.ts';
import { StockUp } from './StockUp.command.ts';

/**
 * Puts the boxes of a session on their days and its shopping on the list, or
 * takes the boxes off again. One queue a person: a session called off right
 * after it was confirmed finds all its boxes there.
 */
export class PlacingBoxes extends Domain.Policy('PlacingBoxes', {
  from: Cooking,
  on: [BatchConfirmed, BatchCalledOff],
}) {}

export const PlacingBoxesLive = PlacingBoxes.toLayer(
  Effect.gen(function* () {
    const cookings = yield* Cooking;
    const days = yield* Day;
    const lists = yield* ShoppingList;

    const place = Effect.fn('PlacingBoxes.place')(function* (person: PersonId, { batch, language }: BatchConfirmed) {
      // Told late: called off since, or its person is forgotten and nothing would take the boxes away again.
      const { current } = yield* cookings.get(person);
      if (current === null) return;
      const batchId = batch.id;
      const { recipes } = batch;
      yield* Effect.forEach(
        batch.boxes,
        ({ date, mealType, recipe: index, storage }) => {
          const recipe = recipes[index];
          // Never so: the boxes were dealt from these dishes.
          if (recipe === undefined) return Effect.void;
          const plan = fittedPlan(boxPlan({ batchId, recipe, storage, language }));
          return days.send(PlanMeal.make({ day: dayOf(person, date), mealType, plan }));
        },
        { concurrency: 1, discard: true },
      );
      const lines = Arr.map(batch.shopping, ({ recipes: dishes, ...line }) => ({
        ...line,
        usedFor: usedFor(recipes, dishes),
      }));
      yield* lists.send(StockUp.make({ person, lines: fittedLines(lines), plannedFor: null, batchId, weekId: null }), {
        commandId: `${batchId}:shopping`,
      });
    });

    return Effect.fn(function* ({ event, source: { id: person } }) {
      if (event._tag === 'BatchConfirmed') {
        // Whoever said yes asks for all that follows.
        return yield* place(person, event).pipe(Effect.provideService(CurrentPerson, { personId: person }));
      }
      yield* Effect.forEach(
        event.dates,
        (date) => days.send(RemoveBoxes.make({ day: dayOf(person, date), batchId: event.batchId })),
        { concurrency: 1, discard: true },
      );
    }, Effect.orDie);
  }),
);
