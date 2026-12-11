import * as Arr from 'effect/Array';
import * as Schema from 'effect/Schema';
import { text, nonNegativeInt, list } from './schema';

/** A plate the coach portions out: what goes on it, and how much of each. */
export const coachPlateSchema = Schema.Struct({
  /** "Ton dîner", "Ton déjeuner". */
  title: text(1, 40),
  items: list(Schema.Struct({ name: text(1, 60), quantity: text(1, 30) }), { min: 1, max: 8 }),
  totalKcal: nonNegativeInt,
  proteinG: nonNegativeInt,
  /** The meal it became once noted from the thread. */
  mealId: Schema.optionalKey(Schema.String),
});

export type CoachPlate = typeof coachPlateSchema.Type;

/** The sentence the plate is noted from, in the words the analysis already reads. */
export function plateDescription(plate: CoachPlate): string {
  return Arr.join(
    Arr.map(plate.items, (item) => `${item.quantity} de ${item.name}`),
    ', ',
  );
}
