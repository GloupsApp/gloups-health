import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Num from 'effect/Number';
import * as Schema from 'effect/Schema';

import { ActivityDay, Review, WeighIn } from '../rules/body.ts';
import { MAX_ADJUST_KCAL } from '../rules/budget-review.ts';
import { Instant } from '../rules/calendar.ts';
import { Profile } from '../rules/profile.ts';
import type { WeighInCorrected } from './CorrectWeighIn.command.ts';
import type { WeighInDeleted } from './DeleteWeighIn.command.ts';
import type { BudgetReviewed } from './ReviewBudget.command.ts';
import type { ProfileSaved } from './SaveProfile.command.ts';
import type { HealthSynced } from './SyncHealth.command.ts';
import type { ReviewUndone } from './UndoReview.command.ts';
import type { WeighedIn } from './WeighIn.command.ts';

/**
 * What is known of a body. The aggregate decides on it and `BodySheet` shows
 * it, so it has one shape, and it is the `BodyFacts` the rules read.
 */
export const BodyState = Schema.Struct({
  /** When its first event was recorded, 0 before: the journey starts there. */
  startedAt: Instant,
  profile: Schema.NullOr(Profile),
  weighIns: Schema.Array(WeighIn),
  /** The instants of the readings the person deleted. */
  deleted: Schema.Array(Instant),
  activity: Schema.Array(ActivityDay),
  /** The review correction in force now. */
  adjustKcal: Schema.Int,
  /** When the next review is due, null before the first. */
  reviewAfter: Schema.NullOr(Instant),
  reviews: Schema.Array(Review),
});
export type BodyState = typeof BodyState.Type;

export const unknownBody: BodyState = {
  startedAt: 0,
  profile: null,
  weighIns: [],
  deleted: [],
  activity: [],
  adjustKcal: 0,
  reviewAfter: null,
  reviews: [],
};

/** When an event was recorded, as an aggregate and a view are both told. */
interface Recorded {
  readonly at: DateTime.Utc;
}

function begun(body: BodyState, { at }: Recorded): BodyState {
  return body.startedAt === 0 ? { ...body, startedAt: DateTime.toEpochMillis(at) } : body;
}

/** The readings changed, and the profile's weight follows the latest one: the budget is worked out from it. */
function weighed(body: BodyState, weighIns: BodyState['weighIns']): BodyState {
  const latest = Arr.reduce(weighIns, null as WeighIn | null, (last, one) =>
    last === null || one.at > last.at ? one : last,
  );
  return {
    ...body,
    weighIns,
    profile: body.profile === null || latest === null ? body.profile : { ...body.profile, weightKg: latest.kg },
  };
}

function typed(body: BodyState, { at, kg }: Pick<WeighIn, 'at' | 'kg'>): BodyState {
  const others = Arr.filter(body.weighIns, (one) => one.at !== at);
  return weighed(body, [...others, { at, kg, source: 'manual' }]);
}

/** The formula is never out by more than this: a figure past it is an error, whoever recorded it. */
function corrected(body: BodyState, adjustKcal: number): BodyState {
  return {
    ...body,
    adjustKcal: Num.clamp(adjustKcal, { minimum: -MAX_ADJUST_KCAL, maximum: MAX_ADJUST_KCAL }),
  };
}

/** One fold for the aggregate, its view, and the phone that predicts it. */
export const foldBody = {
  ProfileSaved: (body: BodyState, { profile }: ProfileSaved, recorded: Recorded): BodyState =>
    weighed({ ...begun(body, recorded), profile }, body.weighIns),
  WeighedIn: (body: BodyState, event: WeighedIn, recorded: Recorded): BodyState => typed(begun(body, recorded), event),
  WeighInCorrected: (body: BodyState, event: WeighInCorrected): BodyState => typed(body, event),
  WeighInDeleted: (body: BodyState, { at }: WeighInDeleted): BodyState => ({
    ...weighed(
      body,
      Arr.filter(body.weighIns, (one) => one.at !== at),
    ),
    deleted: Arr.contains(body.deleted, at) ? body.deleted : [...body.deleted, at],
  }),
  HealthSynced: (body: BodyState, event: HealthSynced, recorded: Recorded): BodyState => {
    const days = Arr.filter(body.activity, ({ date }) => !Arr.some(event.activity, (day) => day.date === date));
    const others = Arr.filter(body.weighIns, ({ at }) => !Arr.some(event.weights, (one) => one.at === at));
    const synced = Arr.map(event.weights, ({ at, kg }): WeighIn => ({ at, kg, source: 'health' }));
    return {
      ...weighed(begun(body, recorded), [...others, ...synced]),
      activity: [...days, ...event.activity],
    };
  },
  BudgetReviewed: (
    body: BodyState,
    { adjustKcal, reviewAfter, verdict }: BudgetReviewed,
    { at }: Recorded,
  ): BodyState => ({
    ...corrected(body, adjustKcal),
    reviewAfter,
    reviews:
      verdict === null
        ? body.reviews
        : [...body.reviews, { at: DateTime.toEpochMillis(at), ...verdict, acknowledged: false, undoneAt: null }],
  }),
  ReviewAcknowledged: (body: BodyState): BodyState => ({
    ...body,
    reviews: Arr.map(body.reviews, (review) => (review.undoneAt === null ? { ...review, acknowledged: true } : review)),
  }),
  ReviewUndone: (body: BodyState, { deltaKcal, reviewedAt }: ReviewUndone, { at }: Recorded): BodyState => ({
    ...corrected(body, body.adjustKcal - deltaKcal),
    reviews: Arr.map(body.reviews, (review) =>
      review.at === reviewedAt ? { ...review, acknowledged: true, undoneAt: DateTime.toEpochMillis(at) } : review,
    ),
  }),
};
