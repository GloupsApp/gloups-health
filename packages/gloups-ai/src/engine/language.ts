import type { Language } from '@gloups/domain/rules/language';
import * as Arr from 'effect/Array';

/**
 * The unit codes the prompts let the model write. The app translates them, so
 * they stay as they are whatever the language.
 */
export const UNIT_CODES = [
  'g',
  'ml',
  'c. à s.',
  'c. à c.',
  'pièce',
  'tranche',
  'part',
  'bol',
  'assiette',
  'verre',
  'carreau',
  'poignée',
  'boule',
  'cuillère',
] as const;

const ENGLISH = `# Output language

Write every text the person reads in natural American English: casual, warm, direct, in the second person, like a friend who knows nutrition. The instructions and context above are in French for you only. Do not answer in French.

Use the app's English words: "l'objectif du jour" is the daily goal (never "budget"), "le défi de la semaine" is the weekly challenge (never "lever"), "poids visé" is target weight, "poids moyen" is average weight, "ta dépense" is your burn, "Collation" is Snack, and "petit-déjeuner", "déjeuner", "dîner" are breakfast, lunch, dinner. Write calories as "cal".

Name foods, dishes, recipes, ingredients and shopping items in English.

Keep JSON keys, enum values, ids and tool names exactly as specified. Write tool arguments in English too, food names for the food table lookup included.

Units stay these codes, untranslated, because the app translates them: ${Arr.join(UNIT_CODES, ', ')}.`;

/**
 * What a system prompt ends with for a person who reads another language than
 * the prompt's. It goes last, after the part kept byte for byte for the cache.
 * French adds nothing: the prompts are French already.
 */
export function languageInstruction(language: Language): string {
  return language === 'fr' ? '' : `\n\n${ENGLISH}`;
}
