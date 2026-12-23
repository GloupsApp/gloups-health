import * as Schema from 'effect/Schema';

import { integerAtLeast, list, nonNegative, text } from './limits.ts';

export const TipKind = Schema.Literals(['resize', 'remove', 'swap']);
export type TipKind = typeof TipKind.Type;

/**
 * What the model proposes for a meal just logged. Flat rather than a union,
 * and lines named by their number: both are what a model fills in reliably.
 */
export const Tip = Schema.Struct({
  /** One sentence, said to the person. */
  text: text(1, 160),
  kind: TipKind,
  /** The line it acts on, counted from 1 in the order it was given. */
  line: integerAtLeast(1),
  /** The new quantity, in the line's own unit; 0 unless resizing. */
  quantity: nonNegative,
  /** One of the line's alternatives; empty unless swapping. */
  name: Schema.String,
});
export type Tip = typeof Tip.Type;

export const TipAnswer = Schema.Struct({ tips: list(Tip, { max: 3 }) });
