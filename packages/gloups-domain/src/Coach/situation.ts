import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Order from 'effect/Order';

import type { CoachSituation, PastMessage } from '../Ai/CoachVoice.ts';
import { personalRecord } from '../Journal/personal-record.ts';
import type { WeighIn } from '../rules/body.ts';
import { daySummary } from '../rules/day.ts';
import type { Kitchen } from '../rules/kitchen.ts';
import type { Lever } from '../rules/lever.ts';
import { progressReport, REPORT_LOOKBACK_DAYS } from '../rules/progress-report.ts';
import type { CoachJournal } from './CoachJournal.ts';
import type { ConversationState } from './Conversation.view.ts';

/** As far back as the phone reads the scale on its first sync. */
const WEIGHT_MONTHS = 24;
/** The messages read back into the prompt. */
const PAST_MESSAGES = 10;

/** The readings since an instant, oldest first. */
export function weighInsSince(input: { readonly weighIns: readonly WeighIn[]; readonly since: number }): WeighIn[] {
  const recent = Arr.filter(input.weighIns, ({ at }) => at >= input.since);
  return Arr.sort(
    recent,
    Order.mapInput(Order.Number, ({ at }: WeighIn) => at),
  );
}

/** Where the person stands, read when the coach answers and kept nowhere. */
export const readSituation = Effect.fn('readSituation')(function* (
  journal: CoachJournal,
  { kitchen, lever }: { readonly kitchen: Kitchen; readonly lever: Lever | null },
) {
  const { now } = journal;
  const { body, timeZone, today } = yield* journal.body;
  const [day, days, habits] = yield* Effect.all(
    [
      journal.day(today),
      journal.lastDays(REPORT_LOOKBACK_DAYS),
      journal.habits,
    ],
    { concurrency: 'unbounded' },
  );
  const { profile, weighIns } = body;
  const since = DateTime.makeUnsafe(now).pipe(DateTime.subtract({ months: WEIGHT_MONTHS }), DateTime.toEpochMillis);
  const situation: CoachSituation = {
    now,
    goal: profile?.goal ?? 'maintain',
    day: daySummary({ date: today, day, body, now }),
    progress: progressReport({ days, body, now, portionFixes: habits.fixes }),
    weighIns: weighInsSince({ weighIns, since }),
    kitchen,
    lever,
    skippedMoments: profile?.skippedMoments ?? [],
    expecting: profile?.expecting ?? false,
    record: personalRecord(habits, timeZone),
  };
  return situation;
});

/** What was said before, latest first. A turn where the coach said and did nothing is no part of it. */
export function pastMessages({ turns }: ConversationState): PastMessage[] {
  const told = Arr.filter(turns, ({ meals, status, text }) => status !== 'open' && (text !== '' || meals.length > 0));
  const messages = Arr.flatMap(told, ({ meals, question, text }): PastMessage[] => [
    {
      role: 'assistant',
      content: text,
      meals: Arr.map(meals, ({ action, id, title, totalKcal }) => ({ id, title, totalKcal, action })),
    },
    { role: 'user', content: question, meals: [] },
  ]);
  return Arr.take(messages, PAST_MESSAGES);
}
