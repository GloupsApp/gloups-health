import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { Food } from '../rules/meal.ts';
import { DayId } from './Day.id.ts';
import { Attempt, Id } from './limits.ts';

export class FoodSpotted extends Domain.Event('FoodSpotted', { readingId: Schema.String, food: Food }) {}

/** One food the model just wrote, to show while it writes the rest. Only the server sends it. */
export class SpotFood extends Domain.Command('SpotFood', {
  input: { day: DayId, readingId: Id, attempt: Attempt, food: Food },
  events: [FoodSpotted],
}) {}
