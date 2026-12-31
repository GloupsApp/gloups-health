import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Stream from 'effect/Stream';

import { ActionRefused, CoachActions } from '../../src/Ai/CoachActions.ts';
import { type CoachEvent, type CoachRequest, CoachVoice } from '../../src/Ai/CoachVoice.ts';
import { AiFailure } from '../../src/Ai/Failure.ts';
import { MealReader, type PhotoRequest } from '../../src/Ai/MealReader.ts';
import { PersonId } from '../../src/Person.id.ts';
import type { BodyFacts } from '../../src/rules/body.ts';
import { daySummary } from '../../src/rules/day.ts';
import { DEFAULT_KITCHEN } from '../../src/rules/kitchen.ts';
import { progressReport } from '../../src/rules/progress-report.ts';

const now = Date.UTC(2026, 10, 18, 18, 40);
const record = { timeZone: 'Europe/Paris', corrections: [], meals: [], fixes: [] };
const caller = { person: PersonId.make('sam'), language: 'fr' as const };
const body: BodyFacts = {
  startedAt: now,
  profile: null,
  weighIns: [],
  activity: [],
  adjustKcal: 0,
  reviewAfter: null,
  reviews: [],
};

/** What a policy puts together: the figures are the rules' own. */
const request: CoachRequest = {
  ...caller,
  question: "J'ai pris une pomme",
  thread: [],
  situation: {
    now,
    goal: body.profile?.goal ?? 'maintain',
    day: daySummary({
      date: '2026-11-18',
      day: { meals: [], reading: [], plans: [], hunger: null, fasted: [] },
      body,
      now,
    }),
    progress: progressReport({ days: [], body, now, portionFixes: record.fixes }),
    weighIns: body.weighIns,
    kitchen: DEFAULT_KITCHEN,
    lever: null,
    skippedMoments: [],
    expecting: false,
    record,
  },
};

const refuse = () => ActionRefused.make({ reason: 'quota_exhausted' });
/** A journal whose owner has no analysis left today. */
const spent = CoachActions.of({
  logMeal: refuse,
  fixMeal: refuse,
  removeMeal: refuse,
  setLever: (lever) => Effect.succeed({ weekOf: '2026-11-16', ...lever }),
  readDays: () => Effect.succeed([]),
  readWeights: () => Effect.succeed([]),
});

it.effect('lets the coach act through the journal, and hear why a gesture was refused', () => {
  const voice = CoachVoice.of({
    answer: ({ question }) =>
      CoachActions.pipe(
        Effect.flatMap((actions) => actions.logMeal({ description: question }, 'call-1')),
        Effect.match({ onFailure: ({ reason }) => reason, onSuccess: (meal) => meal.title }),
        Effect.map(
          (text): readonly CoachEvent[] => [
            { _tag: 'Working', tool: 'log_meal' },
            { _tag: 'Answered', text, meals: [], lever: null, plate: null },
          ],
        ),
        Stream.fromIterableEffect,
      ),
  });
  return Effect.gen(function* () {
    const events = yield* voice.answer(request).pipe(Stream.runCollect, Effect.provideService(CoachActions, spent));
    expect(events.at(-1)).toMatchObject({ _tag: 'Answered', text: 'quota_exhausted' });
  });
});

const photo: PhotoRequest = {
  ...caller,
  image: new Uint8Array([255, 216]),
  mediaType: 'image/jpeg',
  eatenAt: now,
  record,
};
const reading = (stream: ReturnType<MealReader['Service']['photo']>) =>
  MealReader.of({
    remembered: () => Effect.succeedNone,
    text: () => AiFailure.make({ code: 'ai_unreadable' }),
    photo: () => stream,
    foods: () => Effect.succeedNone,
    correction: () => AiFailure.make({ code: 'ai_unreadable' }),
  });

it.effect('ends a reading with a code, and none of the words of the provider', () =>
  Effect.gen(function* () {
    const busy = AiFailure.make({ code: 'ai_overloaded' });
    const reader = reading(Stream.make({ _tag: 'Restarted' as const }).pipe(Stream.concat(Stream.fail(busy))));
    const failure = yield* reader.photo(photo).pipe(Stream.runDrain, Effect.flip);
    expect(failure).toMatchObject({ _tag: 'AiFailure', code: 'ai_overloaded' });
    expect(failure.message).toBe('');
    expect(failure.cause).toBeUndefined();
  }),
);

it.effect('cancels a reading by interrupting it', () =>
  Effect.gen(function* () {
    let open = true;
    const closing = Effect.sync(() => {
      open = false;
    });
    const reader = reading(Stream.never.pipe(Stream.ensuring(closing)));
    const run = yield* reader.photo(photo).pipe(Stream.runDrain, Effect.forkChild({ startImmediately: true }));
    expect(open).toBe(true);
    yield* Fiber.interrupt(run);
    expect(open).toBe(false);
  }),
);
