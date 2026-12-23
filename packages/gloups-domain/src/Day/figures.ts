import * as Arr from 'effect/Array';
import { dual } from 'effect/Function';
import * as Struct from 'effect/Struct';

import {
  type Alternative,
  type Line,
  type Meal,
  rescaled,
  resized,
  served,
  swapped,
} from '../rules/meal.ts';
import type { DayLine, Unscaled } from './Meal.ts';

/*
 * Two things move a whole meal: the reference its photo was measured against,
 * and what was left on the plate. Both are absolute, and every figure is worked
 * out from the food as it was first served, so the same answers give the same
 * figures in whatever order they were given, and taking one back loses nothing.
 */

export type Scaling = Pick<Meal, 'scaleFactor' | 'eatenShare'>;

const isPlain = ({ eatenShare, scaleFactor }: Scaling) => scaleFactor === 1 && eatenShare === 1;

/** An alternative is for the same quantity as its line, so it moves with it. */
function alternativesTimes(alternatives: readonly Alternative[], factor: number): Alternative[] {
  return Arr.map(alternatives, ({ name, ...figures }) => ({
    name,
    ...Struct.omit(rescaled({ quantity: 1, unit: '', grams: null, ...figures }, factor), ['quantity', 'unit', 'grams']),
  }));
}

/** The reference moves the figures alone; what was left moves the quantity with them. */
function scaled({ alternatives, portion }: Unscaled, { eatenShare, scaleFactor }: Scaling): Unscaled {
  const factor = scaleFactor * eatenShare;
  const { grams, quantity } = served(portion, eatenShare);
  return {
    portion: { ...rescaled(portion, factor), quantity, grams },
    alternatives: alternativesTimes(alternatives, factor),
  };
}

/** The way back. The quantity keeps its decimals: it is never shown. */
function unscaled({ alternatives, portion }: Unscaled, { eatenShare, scaleFactor }: Scaling): Unscaled {
  const factor = 1 / (scaleFactor * eatenShare);
  return {
    portion: {
      ...rescaled(portion, factor),
      quantity: portion.quantity / eatenShare,
      grams: portion.grams === null ? null : portion.grams / eatenShare,
    },
    alternatives: alternativesTimes(alternatives, factor),
  };
}

/** A food put on a meal as it counts, whatever that meal was told before. */
export const lineOn: {
  (scaling: Scaling): (line: Line) => DayLine;
  (line: Line, scaling: Scaling): DayLine;
} = dual(2, (line: Line, scaling: Scaling): DayLine => ({
  ...line,
  unscaled: isPlain(scaling) ? null : unscaled(line, scaling),
}));

/** The line once its meal is told another reference, or another share. */
export const rescaledLine: {
  (scaling: Scaling): (line: DayLine) => DayLine;
  (line: DayLine, scaling: Scaling): DayLine;
} = dual(2, (line: DayLine, scaling: Scaling): DayLine => {
  const first = line.unscaled ?? { portion: line.portion, alternatives: line.alternatives };
  return isPlain(scaling)
    ? { ...line, ...first, unscaled: null }
    : { ...line, ...scaled(first, scaling), unscaled: first };
});

/** More or less of the food, or the same said in another unit. */
export const resizedLine: {
  (input: { readonly quantity: number; readonly unit: string | undefined; readonly scaling: Scaling }): (
    line: DayLine,
  ) => DayLine;
  (
    line: DayLine,
    input: { readonly quantity: number; readonly unit: string | undefined; readonly scaling: Scaling },
  ): DayLine;
} = dual(2, (line: DayLine, { quantity, scaling, unit }): DayLine => {
  const sameUnit = unit === undefined || unit === line.portion.unit;
  const factor = sameUnit && line.portion.quantity > 0 ? quantity / line.portion.quantity : 1;
  return lineOn(
    {
      ...line,
      portion: resized(line.portion, quantity, unit),
      alternatives: alternativesTimes(line.alternatives, factor),
    },
    scaling,
  );
});

/** The line once it is one of its alternatives. As it was, when it has none of that name. */
export const swappedLine: {
  (name: string): (line: DayLine) => DayLine;
  (line: DayLine, name: string): DayLine;
} = dual(2, (line: DayLine, name: string): DayLine => {
  const now = swapped(line, name) ?? line;
  const first = line.unscaled === null ? null : swapped({ ...line, ...line.unscaled }, name);
  return {
    ...now,
    unscaled: first === null ? line.unscaled : { portion: first.portion, alternatives: first.alternatives },
  };
});
