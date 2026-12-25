import type { CoachMeal } from '@gloups/domain/Ai/CoachActions';
import { replyOfMeals } from '@gloups/domain/Coach/reply';
import type { Language } from '@gloups/domain/rules/language';
import { unitLabel } from '@gloups/domain/rules/units';
import * as Str from 'effect/String';

const PLATE: Record<Language, string> = {
  en: "Here's an idea, with the amounts just below.",
  fr: 'Voici une idée, avec les quantités juste en dessous.',
};
const LOST: Record<Language, string> = {
  en: "I couldn't get to the end of that. Could you rephrase?",
  fr: "Je n'ai pas réussi à aller au bout, reformule ?",
};

/**
 * What the person reads. A turn that ran out of rounds, or ended on a card
 * with no words, may still have done what was asked: it says so.
 */
export function replyOf(input: {
  readonly words: string;
  readonly meals: readonly CoachMeal[];
  readonly showedPlate: boolean;
  readonly language: Language;
}): string {
  const { language, meals, showedPlate, words } = input;
  if (words !== '') return words;
  if (meals.length > 0) return replyOfMeals({ meals, language });
  return (showedPlate ? PLATE : LOST)[language];
}

/**
 * A plate card's quantity as the person reads it. The prompts keep unit codes
 * French so the app can translate them, but a card's quantity is plain text the
 * app shows as it is, so "1 c. à c." becomes "1 tsp" here. Anything that is not
 * a number then a known code is left alone.
 */
export function plateQuantity({ language, quantity }: { readonly quantity: string; readonly language: Language }): string {
  if (language === 'fr') return quantity;
  const match = /^(\d+(?:[.,]\d+)?|\d+\/\d+)\s+(.+)$/u.exec(Str.trim(quantity));
  if (match === null) return quantity;
  const [, number = '', unit = ''] = match;
  const amount = Str.replace(',', '.')(number);
  const parts = Str.split('/')(amount);
  const count = parts.length === 2 ? Number(parts[0]) / Number(parts[1]) : Number(amount);
  const label = unitLabel(unit, parts.length === 2 && count <= 1 ? 1 : count, language);
  return label === unit ? quantity : `${amount} ${label}`;
}
