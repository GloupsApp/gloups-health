import type { Language } from '@gloups/domain/rules/language';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import { pipe } from 'effect/Function';
import * as Str from 'effect/String';
import { Digest } from 'effect/crypto';

import type { PersonalText } from './record.ts';

const utf8 = new TextEncoder();

/**
 * Keyed on what the model was actually asked, context included. Two people
 * whose prompts carry nothing personal ask the same question and share one
 * answer: that halves the calls and stops the same plate coming back at 635
 * for one of them and 735 for the other. As soon as habits or corrections
 * enter the prompt, the key parts and each gets their own.
 *
 * The hour is part of it because the same words at breakfast and at dinner
 * are not the same portion. The language is too, because the foods come back
 * named in it; French keeps the keys it had before there was a choice.
 */
export const cacheKey = Effect.fn('cacheKey')(function* (asked: {
  readonly text: string;
  /** On the person's clock. */
  readonly hour: number;
  readonly personal: PersonalText;
  readonly language: Language;
}) {
  const { corrections, habits, portions } = asked.personal;
  const text = pipe(asked.text, Str.trim, Str.toLowerCase, Str.replace(/\s+/g, ' '));
  // Everything personal that reaches the prompt reaches the key, or two people
  // with different kitchens would share one answer.
  const personal = `${habits}|${portions}|${Arr.join(corrections, '|')}`;
  const spoken = asked.language === 'fr' ? '' : `|${asked.language}`;
  const digest = yield* Digest.Digest;
  return yield* digest.digestHex(Digest.sha256, utf8.encode(`${text}|${asked.hour}|${personal}${spoken}`));
});
