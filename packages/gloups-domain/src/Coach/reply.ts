import * as Arr from 'effect/Array';

import type { CoachMeal } from '../Ai/CoachActions.ts';
import type { Language } from '../rules/language.ts';

const ACTION_LABEL: Record<Language, Record<CoachMeal['action'], string>> = {
  en: { logged: 'logged', fixed: 'fixed', removed: 'removed' },
  fr: { logged: 'noté', fixed: 'corrigé', removed: 'retiré' },
};
const UNIT: Record<Language, string> = { en: 'cal', fr: 'kcal' };

/** What the coach did, for a turn that did it and has no words of its own. */
export function replyOfMeals(input: { readonly meals: readonly CoachMeal[]; readonly language: Language }): string {
  const { language, meals } = input;
  return Arr.join(
    Arr.map(meals, (meal) => `${meal.title} ${ACTION_LABEL[language][meal.action]}, ${meal.totalKcal} ${UNIT[language]}.`),
    ' ',
  );
}
