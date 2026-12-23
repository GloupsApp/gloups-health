import * as Schema from 'effect/Schema';

import { Alternative, Food, Portion, Serving } from '../rules/meal.ts';
import { Plan } from '../rules/planned.ts';

/*
 * What a command accepts. The limits stop here: events and state set none,
 * because they are kept for ever and hold meals logged under older rules. They
 * leave room for those meals, which can be logged again.
 */

const nonNegative = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0));
const wholeCalories = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const text = (maximum: number) => Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(maximum));

/** An id the phone or the server makes for a meal, a reading or a line. */
export const Id = text(64);
/** A meal's title, or the name of a food, brand included. */
export const Name = text(200);
export const Unit = text(24);
/** How much of a food. More than ten kilos is a slip of the finger. */
export const Quantity = Schema.Finite.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(10_000));
/** The run of a reading, counted from 1. */
export const Attempt = Schema.Int.check(Schema.isGreaterThan(0));

const figures = {
  kcal: wholeCalories,
  proteinG: nonNegative,
  carbG: nonNegative,
  fatG: nonNegative,
  fiberG: nonNegative,
  alcoholG: nonNegative,
};

const servingInput = {
  ...Serving.fields,
  name: Name,
  portion: Schema.Struct({
    ...Portion.fields,
    quantity: nonNegative,
    unit: Unit,
    grams: Schema.NullOr(nonNegative),
    ...figures,
  }),
};

export const FoodInput = Schema.Struct({
  ...Food.fields,
  ...servingInput,
  confidence: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
  alternatives: Schema.Array(Schema.Struct({ ...Alternative.fields, name: Name, ...figures })).check(
    Schema.isMaxLength(10),
  ),
});

const atLeastOne = [Schema.isMinLength(1), Schema.isMaxLength(100)] as const;

export const Foods = Schema.Array(FoodInput).check(...atLeastOne);
/** Foods whose values are known, from a favourite or typed in. */
export const Servings = Schema.Array(Schema.Struct(servingInput)).check(...atLeastOne);

/** How wide the plausible range is, as a share of the total. */
export const Spread = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }));

/** Where a photo is kept. */
export const PhotoKey = text(300);
/** What the person says of a meal, typed or spoken. */
export const Words = text(1_000);
export const Note = Schema.String.check(Schema.isMaxLength(500));

const { doneMealId: _made, ...plan } = Plan.fields;

/** A plan as someone makes it: only eating it says which meal it became. */
export const PlanInput = Schema.Struct({
  ...plan,
  title: Name,
  totalKcal: wholeCalories,
  proteinG: nonNegative,
  carbG: nonNegative,
  fatG: nonNegative,
  fiberG: nonNegative,
});
