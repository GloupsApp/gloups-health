import type { PersonalRecord } from '@gloups/domain/Ai/MealReader';
import { frequentHabits, type Habit, matchingHabits } from '@gloups/domain/rules/habits';
import { learnedPortions } from '@gloups/domain/rules/portions';
import * as Arr from 'effect/Array';

import { describeHabits } from './habits.ts';
import { describePortions } from './portions.ts';

/** A person's record in the words of the prompts. An empty text says nothing is known. */
export interface PersonalText {
  readonly corrections: readonly string[];
  readonly habits: string;
  /** The portions this person keeps putting right, in their own numbers. */
  readonly portions: string;
}

const worded = ({ corrections, fixes }: PersonalRecord, habits: readonly Habit[]): PersonalText => ({
  corrections,
  habits: describeHabits(habits),
  portions: describePortions(learnedPortions(fixes)),
});

/** With the plates that come back most often: nothing has been named yet. */
export const usualText = (record: PersonalRecord): PersonalText => worded(record, frequentHabits(record.meals));

/** With the habits the words of a sentence point at. */
export const textAbout = ({ record, text }: { readonly record: PersonalRecord; readonly text: string }): PersonalText =>
  worded(record, matchingHabits(record.meals, text));

/** What they put right, which ends every message that estimates a plate. */
export function saidOfThem({ corrections, portions }: PersonalText): string {
  // Portions put right by hand, more than once, on the same food. These are
  // measurements from their kitchen, not guesses: prefer them to any default.
  const served =
    portions === ''
      ? ''
      : `\n\nCe qu'elle sert vraiment, d'après ses propres rectifications. Sers-toi de ces quantités plutôt que des portions par défaut:\n${portions}`;
  const recent = Arr.isReadonlyArrayNonEmpty(corrections)
    ? `\n\nCorrections récentes de cette personne, à prendre en compte:\n${Arr.join(
        Arr.map(corrections, (correction) => `- ${correction}`),
        '\n',
      )}`
    : '';
  return `${served}${recent}`;
}
