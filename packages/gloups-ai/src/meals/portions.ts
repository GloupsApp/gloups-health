import type { LearnedPortion } from '@gloups/domain/rules/portions';
import * as Arr from 'effect/Array';

/** What the model tends to get wrong on this food, in its own numbers. */
function drifted(drift: number): string {
  if (drift >= 1.2) return `, tu la surestimes d'environ ${Math.round((drift - 1) * 100)} %`;
  if (drift <= 0.83) return `, tu la sous-estimes d'environ ${Math.round((1 / drift - 1) * 100)} %`;
  return '';
}

/** How much they really serve, as the model reads it. */
export function describePortions(portions: readonly LearnedPortion[]): string {
  return Arr.join(
    Arr.map(
      portions,
      ({ drift, name, quantity, times, unit }) =>
        `- ${name}: ${quantity} ${unit} chez elle${drifted(drift)}${times > 2 ? ` (rectifié ${times} fois)` : ''}`,
    ),
    '\n',
  );
}
