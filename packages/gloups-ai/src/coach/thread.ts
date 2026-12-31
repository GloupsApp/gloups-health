import type { CoachMeal } from '@gloups/domain/Ai/CoachActions';
import type { PastMessage } from '@gloups/domain/Ai/CoachVoice';
import * as Arr from 'effect/Array';

/**
 * The thread of a conversation, not its transcript. An answer that ran long
 * must not push the day's numbers out of the prompt, so the window is counted
 * in characters and the oldest messages fall off first.
 */
const THREAD_CHARS = 2500;

const ACTION: Record<CoachMeal['action'], string> = { logged: 'noté', fixed: 'corrigé', removed: 'retiré' };

function lineOf({ content, meals, role }: PastMessage): string {
  // What a turn did to the journal travels with its words, so "annule ça" has
  // something to point at.
  const done = Arr.join(
    Arr.map(meals, ({ action, title, totalKcal }) => `${ACTION[action]}: ${title}, ${totalKcal} kcal`),
    '; ',
  );
  return `${role === 'user' ? 'Elle' : 'Toi'}: ${content}${done === '' ? '' : ` [${done}]`}`;
}

/** The past messages that fit, given newest first and told oldest first. */
export function threadWindow(thread: readonly PastMessage[]): string {
  let left = THREAD_CHARS;
  const kept = Arr.takeWhile(Arr.map(thread, lineOf), (line) => {
    left -= line.length;
    return left >= 0;
  });
  return Arr.join(Arr.reverse(kept), '\n\n');
}
