import * as Arr from 'effect/Array';
import * as Str from 'effect/String';

import type { PlanMeal } from '../Day/PlanMeal.command.ts';
import type { Ingredient, Plan } from '../rules/planned.ts';
import type { StockUp } from './StockUp.command.ts';

/*
 * The model is told of no longest text, and the commands set one: its words are
 * cut to what `PlanInput` and `StockLine` accept.
 */

const name = Str.slice(0, 200);
const sentence = Str.slice(0, 1_000);
const MOST = 100;

const cut = (text: string | null, to: (text: string) => string) => (text === null ? null : to(text));

const ingredient = ({ alternative, name: called, quantity }: Ingredient): Ingredient => ({
  name: name(called),
  quantity: cut(quantity, name),
  alternative: cut(alternative, name),
});

/** A plan as `PlanMeal` accepts it. */
export function fittedPlan({ doneMealId: _made, ...plan }: Plan): PlanMeal['plan'] {
  return {
    ...plan,
    title: name(plan.title),
    ingredients: Arr.map(Arr.take(plan.ingredients, MOST), ingredient),
    description: cut(plan.description, sentence),
    steps: Arr.map(Arr.take(plan.steps, MOST), sentence),
    note: cut(plan.note, sentence),
  };
}

/** What to buy, as `StockUp` accepts it. */
export function fittedLines(lines: readonly (Ingredient & { readonly usedFor: string | null })[]): StockUp['lines'] {
  return Arr.map(Arr.take(lines, MOST), ({ usedFor, ...line }) => ({
    ...ingredient(line),
    // ", rice" is no name for a dish, and an empty one is refused.
    usedFor: usedFor === '' ? null : cut(usedFor, name),
  }));
}
