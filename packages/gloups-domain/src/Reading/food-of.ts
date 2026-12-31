import * as Struct from 'effect/Struct';

import type { EstimationItem } from '../Ai/Estimation.ts';
import type { Food } from '../rules/meal.ts';

/** A food as the model wrote it, as a meal holds it: what it matched in the food table served its figures. */
export function foodOf(item: EstimationItem): Food {
  const { alternatives, confidence, hidden, name, ...measured } = item;
  return { name, hidden, confidence, alternatives, portion: Struct.omit(measured, ['ciqualCode']) };
}
