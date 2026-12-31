import * as Domain from '@alchemy.run/domain';
import type * as Aggregate from '@alchemy.run/domain/Aggregate';
import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Num from 'effect/Number';
import * as Option from 'effect/Option';
import * as Order from 'effect/Order';
import * as Record from 'effect/Record';
import * as Schema from 'effect/Schema';

import { AcknowledgeReview, ReviewAcknowledged } from '../src/Body/AcknowledgeReview.command.ts';
import { Body } from '../src/Body/Body.aggregate.ts';
import { type BodyState, unknownBody } from '../src/Body/Body.state.ts';
import { BodySheet, BodySheetLive } from '../src/Body/BodySheet.view.ts';
import { CorrectWeighIn, WeighInCorrected } from '../src/Body/CorrectWeighIn.command.ts';
import { DeleteWeighIn, WeighInDeleted } from '../src/Body/DeleteWeighIn.command.ts';
import { BudgetReviewed, ReviewBudget } from '../src/Body/ReviewBudget.command.ts';
import { GoalRefused, NotAnAdult, ProfileIncomplete, ProfileSaved, SaveProfile } from '../src/Body/SaveProfile.command.ts';
import { HealthSynced, SyncHealth } from '../src/Body/SyncHealth.command.ts';
import { NothingToUndo, ReviewUndone, UndoReview } from '../src/Body/UndoReview.command.ts';
import { WeighedIn, WeighIn } from '../src/Body/WeighIn.command.ts';
import { SetTimeZone } from '../src/Body/SetTimeZone.command.ts';
import { WeighInNotFound } from '../src/Body/WeighInNotFound.rejection.ts';
import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import { PersonId } from '../src/Person.id.ts';
import { type ActivityDay, pendingReview, type Verdict, type WeighIn as WeighInReading } from '../src/rules/body.ts';
import { DAY_MS, utcDay } from '../src/rules/calendar.ts';
import type { WeightReading } from '../src/rules/health.ts';
import type { JournalDay } from '../src/rules/journal.ts';
import type { Profile } from '../src/rules/profile.ts';
import { Session } from '../src/Session.middleware.ts';
import { Throttle } from '../src/Throttle.middleware.ts';

class Bodies extends Domain.Model('Bodies', { aggregates: [Body], views: [BodySheet] }) {}
class BodiesApi extends Domain.Api('BodiesApi', { model: Bodies, commands: ['WeighIn'], views: ['BodySheet'] }) {}

const story = Story.make(Bodies, { layer: BodySheetLive });
const sam = PersonId.make('sam');
const alex = PersonId.make('alex');
const body = Body.ref(sam);
const asSam = Story.provide(CurrentPerson, { personId: sam });
const asAlex = Story.provide(CurrentPerson, { personId: alex });
const refused = Story.rejected(NotYours.make());
const nothing = Story.then(body);

const now = Date.UTC(2026, 8, 30, 12);
const today = Story.clock(now);
const yesterday = now - DAY_MS;
const profile = {
  sex: 'female',
  birthYear: 1990,
  heightCm: 168,
  weightKg: 75,
  activityLevel: 'light',
  goal: 'lose',
  rateKgPerWeek: 0.25,
  targetWeightKg: 68,
  timeZone: 'Europe/Paris',
  expecting: false,
  skippedMoments: [],
} as const satisfies Profile;

const save = (extra: Partial<SaveProfile['profile']> = {}) =>
  Story.when(SaveProfile.make({ person: sam, profile: { ...profile, ...extra } }));
const saved = (extra: Partial<Profile> = {}) => ProfileSaved.make({ profile: { ...profile, ...extra } });
const weigh = (at: number, kg: number) => Story.when(WeighIn.make({ person: sam, at, kg }));
const weighed = (at: number, kg: number) => WeighedIn.make({ at, kg });
const sync = (weights: readonly WeightReading[], activity: readonly ActivityDay[] = []) =>
  Story.when(SyncHealth.make({ person: sam, weights, activity }));
const synced = (weights: readonly WeightReading[], activity: readonly ActivityDay[] = []) =>
  HealthSynced.make({ weights, activity });
const shows = (expected: Partial<BodyState>) => Story.view(BodySheet, body, expected);
/** The weight the profile has, over this many readings. */
const weighs = (kg: number, readings: number) =>
  Story.view(BodySheet, body, ({ profile: known, weighIns }) => {
    expect([known?.weightKg, weighIns.length]).toEqual([kg, readings]);
  });

describe('the profile', () => {
  it.effect('is where the journey and the weight curve start', () =>
    story(
      today,
      asSam,
      save(),
      Story.then(body, saved(), weighed(now, 75)),
      shows({ startedAt: now, profile, weighIns: [{ at: now, kg: 75, source: 'manual' }] }),
    ),
  );

  it.effect('reads a new weight as a reading, and an unchanged one as none', () =>
    story(
      today,
      asSam,
      Story.given(body, saved(), weighed(yesterday, 75)),
      save({ heightCm: 169 }),
      Story.then(body, saved({ heightCm: 169 })),
      save({ weightKg: 74 }),
      Story.then(body, saved({ weightKg: 74 }), weighed(now, 74)),
      weighs(74, 2),
      shows({ startedAt: now }),
    ),
  );

  it.effect('keeps what another phone said since of all they did not change', () =>
    story(
      today,
      asSam,
      Story.given(body, saved(), weighed(yesterday, 72)),
      Story.when(SaveProfile.make({ person: sam, profile: { goal: 'maintain' } })),
      Story.then(body, saved({ weightKg: 72, goal: 'maintain', targetWeightKg: null })),
      weighs(72, 1),
    ),
  );

  it.effect('says everything the first time', () =>
    story(
      today,
      asSam,
      Story.when(SaveProfile.make({ person: sam, profile: { goal: 'maintain' } })),
      Story.rejected(ProfileIncomplete.make()),
    ),
  );

  it.effect('follows the clock of the phone, once there is one', () => {
    const lives = (timeZone: string) => Story.when(SetTimeZone.make({ person: sam, timeZone }));
    return story(
      today,
      asSam,
      lives('America/New_York'),
      nothing,
      save(),
      Story.then(body, saved(), weighed(now, 75)),
      lives('America/New_York'),
      Story.then(body, saved({ timeZone: 'America/New_York' })),
      lives('America/New_York'),
      nothing,
      asAlex,
      lives('Europe/Paris'),
      refused,
    );
  });

  it.effect('is kept tidied: no target for who only maintains, and each skipped moment once', () =>
    story(
      today,
      asSam,
      Story.given(body, weighed(yesterday, 75), saved()),
      save({ goal: 'maintain', skippedMoments: ['breakfast', 'breakfast'] }),
      Story.then(body, saved({ goal: 'maintain', targetWeightKg: null, skippedMoments: ['breakfast'] })),
    ),
  );

  it.effect('takes no goal to lose from or towards an underweight, or while expecting', () =>
    story(
      today,
      asSam,
      save({ weightKg: 52, targetWeightKg: null }),
      Story.rejected(GoalRefused.make({ reason: 'underweight' })),
      save({ targetWeightKg: 52 }),
      Story.rejected(GoalRefused.make({ reason: 'underweight' })),
      save({ expecting: true }),
      Story.rejected(GoalRefused.make({ reason: 'expecting' })),
      save({ expecting: true, goal: 'maintain' }),
      Story.then(body, saved({ expecting: true, goal: 'maintain', targetWeightKg: null }), weighed(now, 75)),
    ),
  );

  it.effect('is for adults, by the year on the server’s clock', () =>
    story(
      Story.clock(Date.UTC(2026, 11, 31, 23)),
      asSam,
      save({ birthYear: 2009 }),
      Story.rejected(NotAnAdult.make()),
      Story.clock(Date.UTC(2027, 0, 1)),
      save({ birthYear: 2009 }),
      Story.then(body, saved({ birthYear: 2009 }), weighed(Date.UTC(2027, 0, 1), 75)),
    ),
  );

  it.effect('is nobody else’s to save', () => story(asAlex, save(), refused));

  it('holds figures a person can have, and at least one meal a day', () => {
    const accepts = (extra: object) => Schema.is(SaveProfile.fields.profile)({ ...profile, ...extra });
    expect(accepts({})).toBe(true);
    expect(accepts({ skippedMoments: ['breakfast', 'lunch'] })).toBe(true);
    for (const wrong of [
      { birthYear: 1919 },
      { heightCm: 99 },
      { heightCm: 251 },
      { weightKg: 29.9 },
      { weightKg: 401 },
      { rateKgPerWeek: -0.1 },
      { rateKgPerWeek: 1.6 },
      { targetWeightKg: 29 },
      { timeZone: 'Mars/Olympus' },
      { skippedMoments: ['snack'] },
      { skippedMoments: ['breakfast', 'lunch', 'dinner'] },
    ]) {
      expect(accepts(wrong)).toBe(false);
    }
  });
});

describe('weigh-ins', () => {
  it.effect('move the profile’s weight when they are the latest, whatever order they come in', () =>
    story(
      asSam,
      Story.given(body, saved(), weighed(yesterday, 75)),
      weigh(now, 74.2),
      Story.then(body, weighed(now, 74.2)),
      weighs(74.2, 2),
      weigh(now - 9 * DAY_MS, 78),
      Story.then(body, weighed(now - 9 * DAY_MS, 78)),
      weighs(74.2, 3),
      weigh(now, 74.1),
      Story.then(body, weighed(now, 74.1)),
      weighs(74.1, 3),
    ),
  );

  it.effect('can be put right, and the correction is the person’s word', () =>
    story(
      asSam,
      Story.given(body, saved(), synced([{ at: now, kg: 70.4 }])),
      Story.when(CorrectWeighIn.make({ person: sam, at: now, kg: 69.8 })),
      Story.then(body, WeighInCorrected.make({ at: now, kg: 69.8 })),
      weighs(69.8, 1),
      sync([{ at: now, kg: 70.4 }]),
      nothing,
      shows({ weighIns: [{ at: now, kg: 69.8, source: 'manual' }] }),
      Story.when(CorrectWeighIn.make({ person: sam, at: now + 1, kg: 70 })),
      Story.rejected(WeighInNotFound.make()),
    ),
  );

  it.effect('are deleted for good, typed or synced, and the weight goes back to the one before', () =>
    story(
      asSam,
      Story.given(body, saved(), synced([{ at: yesterday, kg: 70.4 }]), weighed(now, 70.1)),
      Story.when(DeleteWeighIn.make({ person: sam, at: now })),
      Story.then(body, WeighInDeleted.make({ at: now })),
      weighs(70.4, 1),
      // The copy the app made of it in the health store does not bring it back.
      sync([{ at: now, kg: 70.1 }]),
      nothing,
      Story.when(DeleteWeighIn.make({ person: sam, at: yesterday })),
      Story.then(body, WeighInDeleted.make({ at: yesterday })),
      sync([{ at: yesterday, kg: 70.4 }]),
      nothing,
      shows({ weighIns: [], deleted: [now, yesterday] }),
      // Deleted on another phone too: gone, as they wanted.
      Story.when(DeleteWeighIn.make({ person: sam, at: now })),
      nothing,
      // One nobody has heard of yet will not come with the next sync either.
      Story.when(DeleteWeighIn.make({ person: sam, at: now + 1 })),
      Story.then(body, WeighInDeleted.make({ at: now + 1 })),
    ),
  );

  it.effect('typed again at an instant that was deleted are kept, and deleting them again changes little', () =>
    story(
      asSam,
      Story.given(body, weighed(now, 75), WeighInDeleted.make({ at: now })),
      weigh(now, 74),
      Story.then(body, weighed(now, 74)),
      shows({ weighIns: [{ at: now, kg: 74, source: 'manual' }], deleted: [now] }),
      Story.when(DeleteWeighIn.make({ person: sam, at: now })),
      Story.then(body, WeighInDeleted.make({ at: now })),
      shows({ weighIns: [], deleted: [now] }),
    ),
  );

  it.effect('are nobody else’s to add, correct or delete', () =>
    story(
      Story.given(body, weighed(now, 75)),
      asAlex,
      weigh(now, 99),
      refused,
      Story.when(CorrectWeighIn.make({ person: sam, at: now, kg: 99 })),
      refused,
      Story.when(DeleteWeighIn.make({ person: sam, at: now })),
      refused,
    ),
  );

  it('are weights a person can have', () => {
    for (const command of [WeighIn, CorrectWeighIn]) {
      const accepts = (kg: number) => Schema.is(command.fields.kg)(kg);
      expect(Arr.map([19.9, 20, 400, 400.1], accepts)).toEqual([false, true, true, false]);
    }
  });

  it('are taken at an instant a calendar has', () => {
    const last = Date.UTC(2100, 0);
    const instants = [-1, 0, last, last + 1, 9e15];
    const expected = [false, true, true, false, false];
    expect(Arr.map(instants, (at) => Schema.is(WeighIn.fields.at)(at))).toEqual(expected);
    const { weights } = SyncHealth.fields;
    expect(Arr.map(instants, (at) => Schema.is(weights)([{ at, kg: 75 }]))).toEqual(expected);
  });
});

describe('a health sync', () => {
  const watch = (date: string, activeKcal: number, steps: number): ActivityDay => ({ date, activeKcal, steps });

  it.effect('starts the journey when nothing came before it', () =>
    story(
      today,
      asSam,
      sync([{ at: yesterday, kg: 75 }]),
      Story.then(body, synced([{ at: yesterday, kg: 75 }])),
      shows({ startedAt: now }),
    ),
  );

  it.effect('brings what is new, and says how much that was', () =>
    story(
      asSam,
      Story.given(body, saved(), weighed(yesterday, 74.2)),
      sync([{ at: now, kg: 73.8 }], [watch('2026-09-02', 1200, 11_200)]),
      Story.then(body, synced([{ at: now, kg: 73.8 }], [watch('2026-09-02', 1200, 11_200)])),
      Story.replied({ daysWritten: 1, weightsWritten: 1 }),
      weighs(73.8, 2),
      sync([{ at: now, kg: 73.8 }], [watch('2026-09-02', 1200, 11_200)]),
      nothing,
      Story.replied({ daysWritten: 0, weightsWritten: 0 }),
    ),
  );

  it.effect('replaces a day rather than piling readings up, and of a day sent twice keeps the last', () =>
    story(
      asSam,
      Story.given(body, synced([], [watch('2026-09-01', 300, 4000), watch('2026-09-02', 1200, 11_200)])),
      sync([], [watch('2026-09-02', 1250, 12_000), watch('2026-09-02', 1300, 13_000)]),
      Story.then(body, synced([], [watch('2026-09-02', 1300, 13_000)])),
      Story.replied({ daysWritten: 1, weightsWritten: 0 }),
      shows({ activity: [watch('2026-09-01', 300, 4000), watch('2026-09-02', 1300, 13_000)] }),
      // The steps of a day can move without its calories.
      sync([], [watch('2026-09-01', 300, 4100)]),
      Story.then(body, synced([], [watch('2026-09-01', 300, 4100)])),
    ),
  );

  it.effect('never overrules a weight the person typed', () =>
    story(
      asSam,
      Story.given(body, weighed(now, 74.2)),
      sync([{ at: now, kg: 99 }]),
      nothing,
      Story.replied({ daysWritten: 0, weightsWritten: 0 }),
      shows({ weighIns: [{ at: now, kg: 74.2, source: 'manual' }] }),
    ),
  );

  it.effect('follows a scale reading that changed in the health store', () =>
    story(
      asSam,
      Story.given(body, synced([{ at: now, kg: 73.8 }])),
      sync([{ at: now, kg: 73.5 }]),
      Story.then(body, synced([{ at: now, kg: 73.5 }])),
      shows({ weighIns: [{ at: now, kg: 73.5, source: 'health' }] }),
    ),
  );

  it.effect('takes two years of readings as one event', () => {
    const history = Arr.makeBy(730, (index) => ({ at: now - (729 - index) * DAY_MS, kg: 80 - index / 100 }));
    return story(
      asSam,
      Story.given(body, saved()),
      sync(history),
      Story.then(body, synced(history)),
      Story.replied({ daysWritten: 0, weightsWritten: 730 }),
      weighs(80 - 7.29, 730),
    );
  });

  it.effect('is nobody else’s to send', () => story(asAlex, sync([{ at: now, kg: 75 }]), refused));

  it('sends no more than ninety days and eight hundred readings, each one plausible', () => {
    const { activity, weights } = SyncHealth.fields;
    const day = watch('2026-09-02', 300, 4000);
    expect(Schema.is(activity)(Arr.replicate(day, 90))).toBe(true);
    expect(Schema.is(activity)(Arr.replicate(day, 91))).toBe(false);
    expect(Schema.is(weights)(Arr.replicate({ at: now, kg: 75 }, 800))).toBe(true);
    expect(Schema.is(weights)(Arr.replicate({ at: now, kg: 75 }, 801))).toBe(false);
    expect(Schema.is(weights)([{ at: now, kg: 5 }])).toBe(false);
    for (const wrong of [{ date: '2026-02-30' }, { activeKcal: 20_001 }, { activeKcal: -1 }, { steps: 200_001 }]) {
      expect(Schema.is(activity)([{ ...day, ...wrong }])).toBe(false);
    }
  });
});

interface Weeks {
  readonly days: readonly JournalDay[];
  readonly weights: readonly WeightReading[];
}

/** Twenty-eight full days at this intake, with a scale moving at this pace down or up to 75 kg. */
const weeks = (kcalPerDay: number, kgPerWeek: number, hungry = 0, until = now): Weeks => {
  const instants = Arr.makeBy(28, (back) => until - (back + 1) * DAY_MS);
  return {
    weights: Arr.map(instants, (at, back) => ({ at, kg: 75 - (kgPerWeek * back) / 7 })),
    days: Arr.map(instants, (eatenAt, back) => ({
      date: utcDay(eatenAt),
      meals: Arr.map(['breakfast', 'lunch', 'dinner'] as const, (mealType) => ({
        eatenAt,
        mealType,
        totalKcal: kcalPerDay / 3,
        proteinG: 0,
        carbG: 0,
        fatG: 0,
        fiberG: 0,
      })),
      hunger: back >= 10 ? null : back < hungry ? 'hungry' : 'ok',
      fasted: [],
    })),
  };
};

describe('the fortnight review', () => {
  const review = ({ days }: Weeks) => Story.when(ReviewBudget.make({ person: sam, window: days }));
  /** Someone who started four months ago, with these readings since. */
  const known = ({ weights }: Weeks, who: Partial<Profile> = {}) =>
    [Story.clock(now - 120 * DAY_MS), Story.given(body, saved(who), synced(weights)), today] as const;
  const said = (verdict: Verdict | null, adjustKcal: number, inDays = 14) =>
    Story.then(body, BudgetReviewed.make({ reviewAfter: now + inDays * DAY_MS, verdict, adjustKcal }));
  /** What a window read whole says, whatever the verdict. Without a correction, the day is 1731 kcal. */
  const whole = { askedKgPerWeek: -0.25, daysLogged: 28, weighIns: 28, hungryDays: 0 } as const;

  it.effect('takes calories off when the scale refuses to fall', () => {
    const window = weeks(2400, 0.75);
    return story(
      ...known(window),
      review(window),
      said({ ...whole, verdict: 'adjusted', deltaKcal: -200, budgetKcal: 1531, observedKgPerWeek: 0.75 }, -200),
    );
  });

  it.effect('gives some when the weight falls faster than asked, hungry or not', () => {
    const window = weeks(1700, -1.4, 6);
    return story(
      ...known(window),
      review(window),
      said(
        { ...whole, verdict: 'adjusted', deltaKcal: 200, budgetKcal: 1931, observedKgPerWeek: -1.4, hungryDays: 6 },
        200,
      ),
    );
  });

  it.effect('takes nothing from someone hungry most evenings', () => {
    const window = weeks(2400, 0.75, 6);
    return story(
      ...known(window),
      review(window),
      said({ ...whole, verdict: 'held', deltaKcal: 0, budgetKcal: 1731, observedKgPerWeek: 0.75, hungryDays: 6 }, 0),
    );
  });

  it.effect('names the rate itself when the weight obeys and the person does not', () => {
    const window = weeks(1725, -0.25, 6);
    return story(
      ...known(window),
      review(window),
      said(
        { ...whole, verdict: 'strained', deltaKcal: 0, budgetKcal: 1731, observedKgPerWeek: -0.25, hungryDays: 6 },
        0,
      ),
    );
  });

  it.effect('does not follow someone losing too fast on days under the floor', () => {
    const window = weeks(1000, -1);
    return story(
      ...known(window),
      review(window),
      said({ ...whole, verdict: 'under_floor', deltaKcal: 0, budgetKcal: 1731, observedKgPerWeek: -1 }, 0),
    );
  });

  it.effect('says nothing when the weight obeys, and looks again in a fortnight', () => {
    const window = weeks(1725, -0.25);
    return story(
      ...known(window),
      review(window),
      said(null, 0),
      shows({ reviews: [], reviewAfter: now + 14 * DAY_MS }),
    );
  });

  it.effect('says nothing on too few days or readings, and looks again tomorrow', () => {
    const window = weeks(2400, 0.75);
    const fewReadings = { ...window, weights: Arr.take(window.weights, 9) };
    return Effect.all(
      [
        story(...known(window), review({ ...window, days: Arr.take(window.days, 20) }), said(null, 0, 1)),
        story(...known(fewReadings), review(fewReadings), said(null, 0, 1)),
      ],
      { concurrency: 1 },
    );
  });

  it.effect('covers the meals someone goes without', () => {
    const window = weeks(2400, 0.75);
    const days = Arr.map(window.days, (day) => ({
      ...day,
      meals: Arr.filter(day.meals, ({ mealType }) => mealType !== 'breakfast'),
    }));
    return story(
      ...known(window, { skippedMoments: ['breakfast'] }),
      review({ ...window, days }),
      said({ ...whole, verdict: 'adjusted', deltaKcal: -200, budgetKcal: 1531, observedKgPerWeek: 0.75 }, -200),
    );
  });

  it.effect('waits five weeks, then a fortnight, and is given once', () => {
    const window = weeks(1725, -0.25);
    return story(
      Story.clock(now - 35 * DAY_MS),
      Story.given(body, saved(), synced(window.weights)),
      Story.clock(now - 1),
      review(window),
      nothing,
      today,
      review(window),
      said(null, 0),
      review(window),
      nothing,
    );
  });

  it.effect('has nothing to review in a body it knows nothing of', () =>
    story(today, review(weeks(2400, 0.75)), nothing),
  );

  const verdict: Verdict = {
    ...whole,
    verdict: 'adjusted',
    deltaKcal: -200,
    budgetKcal: 1690,
    observedKgPerWeek: 0.75,
  };
  const cut = (deltaKcal: number, adjustKcal: number) =>
    BudgetReviewed.make({ reviewAfter: now, verdict: { ...verdict, deltaKcal }, adjustKcal });
  const undo = Story.when(UndoReview.make({ person: sam }));
  const acknowledge = Story.when(AcknowledgeReview.make({ person: sam }));

  const waiting = (at: number | null) =>
    Story.view(BodySheet, body, ({ reviews }) => {
      expect(pendingReview(reviews)?.at ?? null).toBe(at);
    });

  it.effect('is read once', () =>
    story(
      asSam,
      acknowledge,
      nothing,
      Story.clock(yesterday),
      Story.given(body, cut(-200, -200)),
      waiting(yesterday),
      acknowledge,
      Story.then(body, ReviewAcknowledged.make({})),
      waiting(null),
      acknowledge,
      nothing,
    ),
  );

  it.effect('is undone from the latest move back, each once, and never when it moved nothing', () =>
    story(
      asSam,
      undo,
      Story.rejected(NothingToUndo.make()),
      Story.clock(now - 3 * DAY_MS),
      Story.given(body, cut(-200, -200)),
      Story.clock(now - 2 * DAY_MS),
      Story.given(body, cut(-150, -350)),
      Story.clock(yesterday),
      Story.given(body, cut(0, -350)),
      today,
      undo,
      Story.then(body, ReviewUndone.make({ reviewedAt: now - 2 * DAY_MS, deltaKcal: -150 })),
      shows({ adjustKcal: -200 }),
      Story.view(BodySheet, body, ({ reviews }) => {
        expect(Arr.map(reviews, ({ acknowledged, undoneAt }) => [acknowledged, undoneAt])).toEqual([
          [false, null],
          [true, now],
          [false, null],
        ]);
      }),
      undo,
      Story.then(body, ReviewUndone.make({ reviewedAt: now - 3 * DAY_MS, deltaKcal: -200 })),
      shows({ adjustKcal: 0 }),
      undo,
      Story.rejected(NothingToUndo.make()),
    ),
  );

  it.effect('is nobody else’s to read or undo', () => story(asAlex, acknowledge, refused, undo, refused));
});

describe('BodySheet', () => {
  const as = (person: PersonId) =>
    BodiesApi.clientInProcess.pipe(
      Effect.provideService(Session, Effect.provideService(CurrentPerson, { personId: person })),
      Effect.provideService(Throttle, (effect) => effect),
    );

  it.live('is for its owner alone', () =>
    Effect.gen(function* () {
      const mine = yield* as(sam);
      const { stream, version } = yield* mine.WeighIn({ person: sam, at: now, kg: 75 });
      const seen = yield* mine.BodySheet.get(sam, { atLeast: { stream, version } });
      expect(seen?.weighIns).toEqual([{ at: now, kg: 75, source: 'manual' }]);

      const theirs = yield* as(alex);
      const answer = yield* theirs.BodySheet.get(sam).pipe(Effect.flip);
      expect(answer).toEqual(NotYours.make());
    }).pipe(Effect.scoped, Effect.provide(Bodies.layer(BodySheetLive).pipe(Layer.provide(Domain.InMemory)))),
  );
});

it.live('a body moved from elsewhere keeps its dates: when it started, and when it was reviewed', () =>
  Effect.gen(function* () {
    const bodies = yield* Body;
    const joined = now - 120 * DAY_MS;
    const verdict: Verdict = {
      verdict: 'held',
      deltaKcal: 0,
      budgetKcal: 1731,
      observedKgPerWeek: 0,
      askedKgPerWeek: -0.25,
      daysLogged: 28,
      weighIns: 28,
      hungryDays: 6,
    };
    yield* bodies.import(
      body,
      [
        { event: saved(), at: DateTime.makeUnsafe(joined) },
        { event: synced([{ at: yesterday, kg: 74 }]), at: DateTime.makeUnsafe(yesterday) },
        {
          event: BudgetReviewed.make({ reviewAfter: now, verdict, adjustKcal: 0 }),
          at: DateTime.makeUnsafe(yesterday),
        },
      ],
      { commandId: 'import:Body:sam' },
    );
    const { profile: known, reviews, startedAt } = yield* bodies.get(body);
    expect({ startedAt, weightKg: known?.weightKg }).toEqual({ startedAt: joined, weightKg: 74 });
    expect(reviews).toEqual([{ at: yesterday, ...verdict, acknowledged: false, undoneAt: null }]);
  }).pipe(Effect.provide(Bodies.layer(BodySheetLive).pipe(Layer.provide(Domain.InMemory)))),
);

/** Few instants and few weights, so that the same reading is typed, synced, corrected and deleted in turn. */
const Reading = Schema.Struct({
  at: Schema.Literals([now, now + 1, now + 2, now + 3]),
  kg: Schema.Literals([70, 71, 72]),
});
const Step = Schema.Union([
  Schema.TaggedStruct('SaveProfile', { weightKg: Reading.fields.kg }),
  Schema.TaggedStruct('WeighIn', Reading.fields),
  Schema.TaggedStruct('CorrectWeighIn', Reading.fields),
  Schema.TaggedStruct('DeleteWeighIn', { at: Reading.fields.at }),
  Schema.TaggedStruct('SyncHealth', { weights: Schema.Array(Reading).check(Schema.isMaxLength(6)) }),
]);

describe('any sequence of commands', () => {
  const context = Context.make(CurrentPerson, { personId: sam });
  const commandFor = (step: typeof Step.Type) => {
    switch (step._tag) {
      case 'SaveProfile':
        return SaveProfile.make({ person: sam, profile: { ...profile, weightKg: step.weightKg } });
      case 'WeighIn':
        return WeighIn.make({ person: sam, at: step.at, kg: step.kg });
      case 'CorrectWeighIn':
        return CorrectWeighIn.make({ person: sam, at: step.at, kg: step.kg });
      case 'DeleteWeighIn':
        return DeleteWeighIn.make({ person: sam, at: step.at });
      case 'SyncHealth':
        return SyncHealth.make({ person: sam, weights: step.weights, activity: [] });
    }
  };

  const rulesHeld = (before: BodyState, command: Aggregate.CommandOf<typeof Body>, at: number): BodyState => {
    const outcome = Body.predict(before, command, { now: DateTime.makeUnsafe(at), context });
    if (outcome._tag === 'Rejected') return before;
    if (outcome._tag === 'Unpredictable') return expect.unreachable('a command could not be decided');
    const { invariants, transitions } = Body.definition;
    const step = { before, after: outcome.state, command, events: outcome.events };
    expect(Arr.filter(Record.values(invariants ?? {}), (rule) => !rule(step.after))).toEqual([]);
    expect(Arr.filter(Record.values(transitions ?? {}), (rule) => rule(step) !== true)).toEqual([]);
    return step.after;
  };

  it.prop(
    'keeps the body’s own rules, one reading an instant, and the latest one as the weight',
    [Schema.Array(Step).check(Schema.isMaxLength(30))],
    ([steps]) => {
      let state = unknownBody;
      for (const [index, step] of steps.entries()) {
        state = rulesHeld(state, commandFor(step), now + index);
        const instants = Arr.map(state.weighIns, ({ at }) => at);
        expect(Arr.dedupe(instants)).toEqual(instants);
        const latest = Arr.last(
          Arr.sort(
            state.weighIns,
            Order.mapInput(Num.Order, ({ at }: WeighInReading) => at),
          ),
        );
        if (state.profile !== null && Option.isSome(latest)) expect(state.profile.weightKg).toBe(latest.value.kg);
      }
    },
    { arbitrary: { runs: 1000 } },
  );

  /** A fortnight goes by, eaten and weighed like this, and maybe the person disagrees with what is said of it. */
  const Fortnight = Schema.Struct({
    kcal: Schema.Literals([1700, 2400, 3200]),
    kgPerWeek: Schema.Literals([-1.4, 0, 0.75]),
    undoes: Schema.Literals([0, 1, 2]),
  });

  it.prop(
    'keeps the correction at what the standing reviews add up to',
    [Schema.Array(Fortnight).check(Schema.isMaxLength(12))],
    ([fortnights]) => {
      let state = rulesHeld(unknownBody, SaveProfile.make({ person: sam, profile }), now - 120 * DAY_MS);
      for (const [index, { kcal, kgPerWeek, undoes }] of fortnights.entries()) {
        const at = now + index * 14 * DAY_MS;
        const { days, weights } = weeks(kcal, kgPerWeek, 0, at);
        state = rulesHeld(state, SyncHealth.make({ person: sam, weights, activity: [] }), at);
        state = rulesHeld(state, ReviewBudget.make({ person: sam, window: days }), at);
        for (const _ of Arr.makeBy(undoes, () => null))
          state = rulesHeld(state, UndoReview.make({ person: sam }), at + 1);
        const standing = Arr.filter(state.reviews, ({ undoneAt }) => undoneAt === null);
        expect(state.adjustKcal).toBe(Num.sumAll(Arr.map(standing, ({ deltaKcal }) => deltaKcal)));
      }
    },
  );
});
