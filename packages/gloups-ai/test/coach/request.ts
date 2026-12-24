import type { CoachRequest } from '@gloups/domain/Ai/CoachVoice';
import { DaySummary } from '@gloups/domain/rules/day';
import { Kitchen } from '@gloups/domain/rules/kitchen';
import { Lever } from '@gloups/domain/rules/lever';
import type { Progress } from '@gloups/domain/rules/progress';
import { Array as Arr, Effect, Schema } from 'effect';

import { sam } from '../engine/engine.ts';
import type { CoachInput } from '../golden/golden.ts';

/** What a day and its meals hold since the cases were written, and the coach says nothing of. */
const sinceThen = {
  day: {
    activeDoneKcal: 0,
    restingKcal: 0,
    movingKcal: 0,
    usualMovingKcal: 0,
    usualSource: 'profile',
    untilRaiseKcal: 0,
    recentActivity: [],
    deltaKcal: 0,
    adjustKcal: 0,
    adjustment: null,
    hunger: null,
    asksHunger: false,
  },
  meal: { hasPhoto: false, photos: [], fiberG: 0, alcoholG: 0, model: null, scale: null, scaleFactor: 1, eatenShare: 1 },
  plan: { minutes: null, ingredients: [], description: null, steps: [], doneMealId: null, batchId: null, note: null },
};

const Listed = Schema.Struct({ meals: Schema.Array(Schema.JsonObject), planned: Schema.Array(Schema.JsonObject) });

/** A golden case, put to the coach as the domain puts it. */
export const requestOf = Effect.fnUntraced(function* ({ day, kitchen, lever, progress, question, thread, ...where }: CoachInput) {
  const { meals, planned } = yield* Schema.decodeUnknownEffect(Listed)(day);
  const request: CoachRequest = {
    ...sam,
    question,
    thread,
    situation: {
      ...where,
      day: yield* Schema.decodeUnknownEffect(DaySummary)({
        ...sinceThen.day,
        ...day,
        meals: Arr.map(meals, (meal) => ({ ...sinceThen.meal, ...meal })),
        planned: Arr.map(planned, (plan) => ({ ...sinceThen.plan, ...plan })),
      }),
      kitchen: yield* Schema.decodeUnknownEffect(Kitchen)(kitchen),
      lever: yield* Schema.decodeUnknownEffect(Schema.NullOr(Lever))(lever),
      // The domain computes it and gives it no schema.
      progress: progress as unknown as Progress,
      weighIns: Arr.map(where.weighIns, ({ kg, measuredAt }) => ({ at: measuredAt, kg })),
    },
  };
  return request;
}, Effect.orDie);
