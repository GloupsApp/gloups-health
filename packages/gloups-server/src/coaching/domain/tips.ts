import type { MealTip, TipAnswer } from '@gloups/contracts';
import { Array as Arr, Function, Number as Num, Option, Schema } from 'effect';

/** Below both of these, a proposal moves nothing anyone would notice. */
const MIN_KCAL = 30;
const MIN_PROTEIN_G = 5;

export interface TipLine {
  id: string;
  quantity: number;
  kcal: number;
  proteinG: number;
  /** What the line can become, as a meal keeps them. */
  alternatives: readonly { name: string; kcal: number; proteinG: number }[];
}

export class InvalidTipAction extends Schema.TaggedError<
  InvalidTipAction,
  { readonly brand: unique symbol }
>()('InvalidTipAction', {}) {}

/** The line once the proposal is applied, or null when it cannot be. */
function afterTip(
  line: TipLine,
  tip: TipAnswer['tips'][number],
  lineCount: number,
): { kcal: number; proteinG: number } | null {
  if (tip.kind === 'resize') {
    if (line.quantity <= 0 || tip.quantity <= 0 || tip.quantity >= line.quantity) return null;
    const factor = tip.quantity / line.quantity;
    return { kcal: Math.round(line.kcal * factor), proteinG: line.proteinG * factor };
  }
  if (tip.kind === 'remove') return lineCount > 1 ? { kcal: 0, proteinG: 0 } : null;
  return Option.match(
    Arr.findFirst(line.alternatives, (other) => other.name === tip.name),
    {
      onNone: () => null,
      onSome: (chosen) => ({ kcal: chosen.kcal, proteinG: chosen.proteinG }),
    },
  );
}

/**
 * The proposals worth showing. The model picks the gesture and says it; the
 * figures are worked out here, by the same arithmetic that applies it, so the
 * tap does what the chip said.
 */
export const tipsWorthShowing: {
  (lines: readonly TipLine[], lineCount: number): (proposed: TipAnswer['tips']) => MealTip[];
  (proposed: TipAnswer['tips'], lines: readonly TipLine[], lineCount: number): MealTip[];
} = Function.dual(3, (proposed: TipAnswer['tips'], lines: readonly TipLine[], lineCount: number): MealTip[] => {
  const tips: MealTip[] = [];
  for (const tip of proposed) {
    const line = lines[tip.line - 1];
    if (line === undefined || Arr.some(tips, (kept) => kept.action.itemId === line.id)) continue;
    const after = afterTip(line, tip, lineCount);
    if (after === null) continue;

    const deltaKcal = after.kcal - line.kcal;
    const deltaProteinG = Num.round(after.proteinG - line.proteinG, 1);
    if (Math.abs(deltaKcal) < MIN_KCAL && Math.abs(deltaProteinG) < MIN_PROTEIN_G) continue;

    tips.push({
      text: tip.text,
      action: {
        kind: tip.kind,
        itemId: line.id,
        ...(tip.kind === 'resize' ? { quantity: tip.quantity } : {}),
        ...(tip.kind === 'swap' ? { name: tip.name } : {}),
      },
      deltaKcal,
      deltaProteinG,
    });
  }
  return tips;
});
