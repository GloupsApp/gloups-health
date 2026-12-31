import * as Arr from 'effect/Array';
import { dual } from 'effect/Function';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { DEFAULT_TIME_ZONE, Instant } from './calendar.ts';
import {
  ageFromBirthYear,
  type BodyInput,
  computeBasalMetabolicRate,
  computeDayObjective,
  type DayObjective,
  usualActivity,
} from './nutrition.ts';
import { correctionFor, type Profile } from './profile.ts';

/** A reading of the scale, named by its instant: two at the same one are one reading. */
export const WeighIn = Schema.Struct({
  at: Instant,
  kg: Schema.Finite,
  /** Typed or put right by hand, or read from the phone's health store. */
  source: Schema.Literals(['manual', 'health']),
});
export type WeighIn = typeof WeighIn.Type;

/** What a watch recorded over one calendar day. */
export const ActivityDay = Schema.Struct({
  date: Schema.String,
  activeKcal: Schema.Finite,
  steps: Schema.Int,
});
export type ActivityDay = typeof ActivityDay.Type;

export const Verdict = Schema.Struct({
  deltaKcal: Schema.Int,
  budgetKcal: Schema.Int,
  observedKgPerWeek: Schema.Finite,
  askedKgPerWeek: Schema.Finite,
  daysLogged: Schema.Int,
  weighIns: Schema.Int,
  hungryDays: Schema.Int,
  /**
   * adjusted: the calories moved. held: they would have gone down, and the
   * evenings said no. strained: the weight obeys and the person does not, so
   * the rate itself is what needs to give. under_floor: the weight falls
   * faster than asked on days eaten under the floor, so the day is the gap.
   */
  verdict: Schema.Literals(['adjusted', 'held', 'strained', 'under_floor']),
});
export type Verdict = typeof Verdict.Type;

/** A verdict the person was given, named by when. */
export const Review = Schema.Struct({
  at: Instant,
  ...Verdict.fields,
  acknowledged: Schema.Boolean,
  /** When they put the calories back, null while the verdict stands. */
  undoneAt: Schema.NullOr(Instant),
});
export type Review = typeof Review.Type;

/** What the rules read of a person's body. The lists come in any order. */
export interface BodyFacts {
  /** When the account was made: the journey starts there. */
  readonly startedAt: number;
  readonly profile: Profile | null;
  readonly weighIns: readonly Pick<WeighIn, 'at' | 'kg'>[];
  readonly activity: readonly ActivityDay[];
  /** The review correction in force now. */
  readonly adjustKcal: number;
  /** When the next review is due, null before the first. */
  readonly reviewAfter: number | null;
  readonly reviews: readonly Review[];
}

/** The person's clock. */
export function timeZoneOf(body: Pick<BodyFacts, 'profile'>): string {
  return body.profile?.timeZone ?? DEFAULT_TIME_ZONE;
}

/**
 * A past day is judged with the body and the corrections it had then: read
 * with today's profile, every day before a lost kilo would lose its objective
 * too, and the history would say the person overate when they did not.
 *
 * The last reading at or before the instant; null before the first.
 */
export const weightAt: {
  (at: number): (weighIns: BodyFacts['weighIns']) => number | null;
  (weighIns: BodyFacts['weighIns'], at: number): number | null;
} = dual(2, (weighIns: BodyFacts['weighIns'], at: number): number | null => {
  let latest: { readonly at: number; readonly kg: number } | null = null;
  for (const reading of weighIns) {
    if (reading.at <= at && (latest === null || reading.at >= latest.at)) latest = reading;
  }
  return latest === null ? null : latest.kg;
});

/** The very first reading, for the days before it; null without any. */
export function firstWeight(weighIns: BodyFacts['weighIns']): number | null {
  const [first] = [...weighIns].sort((left, right) => left.at - right.at);
  return first === undefined ? null : first.kg;
}

type Move = Pick<Review, 'at' | 'deltaKcal' | 'undoneAt'>;

/**
 * The review correction in force at the instant, walked back from today's:
 * what was added since is taken off, and what was undone since was still on.
 */
export const adjustAt: {
  (at: number, current: number): (reviews: readonly Move[]) => number;
  (reviews: readonly Move[], at: number, current: number): number;
} = dual(3, (reviews: readonly Move[], at: number, current: number): number => {
  let adjust = current;
  for (const one of reviews) {
    if (one.at > at && one.undoneAt === null) adjust -= one.deltaKcal;
    else if (one.at <= at && one.undoneAt !== null && one.undoneAt > at) adjust += one.deltaKcal;
  }
  return adjust;
});

/** What a watch recorded that day, null when nothing was read. */
export const activityOn: {
  (date: string): (activity: readonly ActivityDay[]) => ActivityDay | null;
  (activity: readonly ActivityDay[], date: string): ActivityDay | null;
} = dual(2, (activity: readonly ActivityDay[], date: string): ActivityDay | null =>
  Option.getOrNull(Arr.findFirst(activity, (day) => day.date === date)),
);

/** The verdict still waiting to be read, if there is one. */
export function pendingReview(reviews: readonly Review[]): Review | null {
  const waiting = Arr.filter(reviews, (review) => !review.acknowledged && review.undoneAt === null);
  return Arr.reduce(waiting, null as Review | null, (latest, review) =>
    latest === null || review.at > latest.at ? review : latest,
  );
}

/** What the scale and the profile say of a body, for the formulas. */
export function bodyOf(input: {
  readonly profile: Profile;
  readonly weightKg: number;
  readonly now: number;
}): BodyInput {
  const { profile } = input;
  return {
    sex: profile.sex,
    ageYears: ageFromBirthYear(profile.birthYear, input.now),
    heightCm: profile.heightCm,
    weightKg: input.weightKg,
  };
}

/**
 * What one day asks, at this weight and with this correction. Every screen goes
 * through it: two answers to one question is how a dashed line ends up
 * contradicting the home screen.
 */
export function objectiveOn(input: {
  readonly body: Pick<BodyFacts, 'activity'>;
  readonly profile: Profile;
  readonly date: string;
  readonly weightKg: number;
  readonly adjustKcal: number;
  /** Whether what a watch recorded that day counts. */
  readonly measured: boolean;
  readonly now: number;
}): DayObjective {
  const { body, profile, date } = input;
  const recorded = input.measured ? activityOn(body.activity, date) : null;
  return computeDayObjective({
    sex: profile.sex,
    basalMetabolicRate: computeBasalMetabolicRate(bodyOf(input)),
    activityLevel: profile.activityLevel,
    goal: profile.goal,
    rateKgPerWeek: profile.rateKgPerWeek,
    adjustKcal: correctionFor(profile, input.adjustKcal),
    measuredKcal: recorded?.activeKcal ?? null,
    usualMovingKcal: usualActivity(body.activity, date).usualKcal,
  });
}
