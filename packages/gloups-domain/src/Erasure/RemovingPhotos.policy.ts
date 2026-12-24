import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { Day } from '../Day/Day.aggregate.ts';
import { photosOf } from '../Day/Reading.ts';
import { MealRemoved } from '../Day/RemoveMeal.command.ts';
import { PhotoStore } from '../PhotoStore.external.ts';

/** The photos of a meal go with it. */
export class RemovingPhotos extends Domain.Policy('RemovingPhotos', { from: Day, on: [MealRemoved] }) {}

export const RemovingPhotosLive = RemovingPhotos.toLayer(
  Effect.gen(function* () {
    const days = yield* Day;
    const photos = yield* PhotoStore;
    return Effect.fn(function* ({ event, source }) {
      // Told late, or again: the same meal may be back since, with the same photos.
      const { meals, reading } = yield* days.get(source.id);
      const shown = [
        ...Arr.flatMap(meals, (meal) => meal.photos),
        ...Arr.flatMap(reading, (one) => photosOf(one.aim)),
      ];
      const keys = Arr.difference(event.photos, shown);
      if (Arr.isArrayNonEmpty(keys)) yield* photos.remove({ keys });
    });
  }),
);
