import * as Arr from 'effect/Array';
import * as Num from 'effect/Number';
import * as Schema from 'effect/Schema';

import type { Tip } from '../Ai/TipAnswer.ts';
import { type Line, type Portion, resized, swapped } from '../rules/meal.ts';

/** Below both of these, a proposal moves nothing anyone would notice. */
const MIN_KCAL = 30;
const MIN_PROTEIN_G = 5;

/** What a proposal does to one line: the command of the same meaning, sent with `choice`. */
export const TipAction = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('resize'), itemId: Schema.String, quantity: Schema.Finite }),
  Schema.Struct({ kind: Schema.Literal('remove'), itemId: Schema.String }),
  Schema.Struct({ kind: Schema.Literal('swap'), itemId: Schema.String, name: Schema.String }),
]);
export type TipAction = typeof TipAction.Type;

/** A proposal as the person reads it: what it says, what it does, and what that moves. */
export const MealTip = Schema.Struct({
  text: Schema.String,
  action: TipAction,
  deltaKcal: Schema.Int,
  deltaProteinG: Schema.Finite,
});
export type MealTip = typeof MealTip.Type;

type Moved = Pick<Portion, 'kcal' | 'proteinG'>;

/** What the proposal does to the line and what it leaves of it, or null when it cannot be done. */
function applied(input: {
  readonly tip: Tip;
  readonly line: Line;
  readonly lineCount: number;
}): { readonly action: TipAction; readonly after: Moved } | null {
  const { line, lineCount, tip } = input;
  const itemId = line.id;
  switch (tip.kind) {
    case 'resize': {
      if (tip.quantity <= 0 || tip.quantity >= line.portion.quantity) return null;
      return {
        action: { kind: 'resize', itemId, quantity: tip.quantity },
        after: resized(line.portion, tip.quantity, undefined),
      };
    }
    case 'remove': {
      return lineCount > 1 ? { action: { kind: 'remove', itemId }, after: { kcal: 0, proteinG: 0 } } : null;
    }
    case 'swap': {
      const other = swapped(line, tip.name);
      return other === null
        ? null
        : { action: { kind: 'swap', itemId, name: tip.name }, after: other.portion };
    }
  }
}

/**
 * The proposals worth showing. The model picks the gesture and says it; the
 * figures are worked out here, by the arithmetic that applies it, so the tap
 * does what the proposal said.
 */
export function tipsWorthShowing(input: {
  readonly proposed: readonly Tip[];
  /** The lines the model was given, in the order it counts them. */
  readonly lines: readonly Line[];
  /** Every line of the meal, those it was not given included. */
  readonly lineCount: number;
}): MealTip[] {
  const tips: MealTip[] = [];
  for (const tip of input.proposed) {
    const line = input.lines[tip.line - 1];
    if (line === undefined || Arr.some(tips, (kept) => kept.action.itemId === line.id)) continue;
    const change = applied({ tip, line, lineCount: input.lineCount });
    if (change === null) continue;

    const deltaKcal = change.after.kcal - line.portion.kcal;
    const deltaProteinG = Num.round(change.after.proteinG - line.portion.proteinG, 1);
    if (Math.abs(deltaKcal) < MIN_KCAL && Math.abs(deltaProteinG) < MIN_PROTEIN_G) continue;
    tips.push({ text: tip.text, action: change.action, deltaKcal, deltaProteinG });
  }
  return tips;
}
