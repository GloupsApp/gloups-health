import { requireRow } from './fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Array as Arr, DateTime, Effect, Option, String as Str } from 'effect';
import { eq, like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Database } from '../src/db/database';
import { signInAs, emailFor } from './sign-in';

describe('progress', () => {
  let app: TestApi;
  let db: Database['Service'];
  let accessToken: string;

  // The day as the API counts it, in the profile's zone: a UTC date is
  // yesterday's from 23:00 to midnight UTC, and the tests failed then.
  const parisDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' });
  // Days are counted on the calendar, not in 24-hour steps: across a clock
  // change, late in the evening, two steps landed on the same date.
  const dayOffset = (offset: number) =>
    DateTime.makeUnsafe(`${parisDay.format(DateTime.toEpochMillis(DateTime.nowUnsafe()))}T12:00:00.000Z`).pipe(
      DateTime.subtract({ days: offset }),
      DateTime.formatIsoDateUtc,
    );
  /** The instant an ISO string names, as the database columns take it. */
  const instant = (iso: string) => DateTime.toDateUtc(DateTime.makeUnsafe(iso));

  /**
   * A user installed fifteen days ago, with four logged days out of the last
   * seven and two weeks of steady loss. The scenarios that only read share one;
   * the ones that write to it get their own.
   */
  const seeded = Effect.fnUntraced(function* (label: string) {
    const signIn = yield* Effect.promise(() => signInAs(app.url, label));
    const userId = signIn.body.userId;
    // Installed before the first reading below, so the road starts there.
    const now = yield* DateTime.now;
    yield* db
      .update(tables.user)
      .set({ createdAt: now.pipe(DateTime.subtract({ days: 15 }), DateTime.toDateUtc) })
      .where(eq(tables.user.id, userId));

    yield* db.insert(tables.profile).values({
      userId,
      sex: 'male',
      birthYear: 1992,
      heightCm: 180,
      weightKg: 75,
      activityLevel: 'moderate',
      goal: 'lose',
      rateKgPerWeek: 0.5,
    });

    // Four logged days out of the last seven, plus a steady loss over two weeks.
    for (const [offset, kcal] of [
      [0, 1980],
      [1, 2240],
      [2, 1870],
      [4, 2050],
    ] as const) {
      yield* db.insert(tables.meal).values({
        userId,
        eatenAt: instant(`${dayOffset(offset)}T12:00:00.000Z`),
        mealType: 'lunch',
        source: 'text',
        status: 'analyzed',
        title: 'Repas',
        totalKcal: kcal,
        kcalLow: kcal - 100,
        kcalHigh: kcal + 100,
        proteinG: 60,
        carbG: 200,
        fatG: 70,
        fiberG: 12,
      });
    }

    for (let offset = 14; offset >= 0; offset -= 1) {
      yield* db.insert(tables.weightEntry).values({
        userId,
        measuredAt: instant(`${dayOffset(offset)}T07:00:00.000Z`),
        kg: 76 - (14 - offset) * 0.06,
        source: 'health',
      });
    }
    return { accessToken: signIn.body.accessToken, userId };
  });

  beforeAll(() =>
    Effect.runPromise(
      Effect.gen(function* () {
        app = yield* Effect.promise(() => startTestApi());
        db = app.db;
        ({ accessToken } = yield* seeded('test-progress-1'));
      }),
    ),
  );

  afterAll(() =>
    app?.close(() =>
      Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, 'test-progress-%')).pipe(Effect.asVoid)),
    ),
  );

  const authFor = (token: string) => () => ({ Authorization: `Bearer ${token}` });

  const read = (token = accessToken) =>
    request(app.url)
      .get('/progress')
      .set({ Authorization: `Bearer ${token}` })
      .expect(200);

  /** A user with a profile and a weight per day, oldest first, ending today. */
  const weighed = Effect.fnUntraced(function* (
    label: string,
    kgs: number[],
    profile: { goal?: 'lose' | 'gain' | 'maintain'; targetWeightKg?: number } = {},
  ) {
    const signIn = yield* Effect.promise(() => signInAs(app.url, label));
    yield* db.insert(tables.profile).values({
      userId: signIn.body.userId,
      sex: 'female',
      birthYear: 1990,
      heightCm: 168,
      weightKg: kgs.at(-1) ?? 70,
      activityLevel: 'light',
      goal: profile.goal ?? 'lose',
      rateKgPerWeek: 0.5,
      targetWeightKg: profile.targetWeightKg ?? 64,
    });
    for (const [index, kg] of kgs.entries()) {
      yield* db.insert(tables.weightEntry).values({
        userId: signIn.body.userId,
        measuredAt: instant(`${dayOffset(kgs.length - 1 - index)}T07:00:00.000Z`),
        kg,
        source: 'health',
      });
    }
    return signIn.body.accessToken as string;
  });

  it('keeps thirty days for the details, gaps included, today last', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* Effect.promise(() => read());

        expect(response.body.month).toHaveLength(30);
        expect(response.body.month.at(-1).date).toBe(dayOffset(0));
        expect(response.body.month.filter((day: { logged: boolean }) => day.logged)).toHaveLength(4);
        expect(response.body.consistency).toEqual({ logged: 4, of: 14 });
      }),
    ));

  it('carries the fibre alongside the three others', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* Effect.promise(() => read());
        const logged = response.body.month.filter((day: { logged: boolean }) => day.logged);

        expect(logged[0]).toMatchObject({ proteinG: 60, carbG: 200, fatG: 70, fiberG: 12 });
      }),
    ));

  it('lays the current week out Monday to Sunday, the days ahead empty', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* Effect.promise(() => read());
        const days = response.body.week.days as { date: string; logged: boolean }[];

        expect(days).toHaveLength(7);
        expect(instant(`${days[0].date}T12:00:00.000Z`).getUTCDay()).toBe(1);
        expect(
          Arr.every(
            Arr.filter(days, (day) => day.date > dayOffset(0)),
            (day) => !day.logged,
          ),
        ).toBe(true);
      }),
    ));

  it('reads the week objective over the days its average counts', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { week, month } = (yield* Effect.promise(() => read())).body;
        const today = month.at(-1).date as string;
        type Day = { date: string; logged: boolean; complete: boolean; budgetKcal: number };
        const soFar = Arr.filter(week.days as Day[], (day) => day.date <= today);
        const counted = Arr.filter(soFar, (day) => day.date !== today && day.logged && day.complete);
        const averaged = counted.length > 0 ? counted : soFar;

        expect(week.budgetKcal).toBe(
          Math.round(Arr.reduce(averaged, 0, (total, day) => total + day.budgetKcal) / averaged.length),
        );
      }),
    ));

  it('says nothing about the estimates until ten portions were put right', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { accessToken, userId } = yield* seeded('test-progress-corrections');
        const before = yield* Effect.promise(() => read(accessToken));
        expect(before.body.corrections).toBeNull();

        const now = yield* DateTime.now;
        yield* db.insert(tables.portionFix).values(
          Array.from({ length: 10 }, (_, at) => ({
            userId,
            source: 'photo' as const,
            name: 'Riz',
            unit: 'g',
            saidQuantity: 180,
            realQuantity: 150,
            saidKcal: 234,
            realKcal: 195,
            createdAt: now.pipe(DateTime.subtract({ minutes: at }), DateTime.toDateUtc),
          })),
        );

        const after = yield* Effect.promise(() => read(accessToken));
        expect(after.body.corrections).toMatchObject({ count: 10, bias: 0.2, spread: 0.2 });
      }),
    ));

  it('reads a light day as whole once its missing meals are said to be skipped', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { accessToken, userId } = yield* seeded('test-progress-light-day');
        const auth = authFor(accessToken);
        const date = dayOffset(5);
        yield* db.insert(tables.meal).values({
          userId,
          eatenAt: instant(`${date}T12:00:00.000Z`),
          mealType: 'lunch',
          source: 'text',
          status: 'analyzed',
          title: 'Salade',
          totalKcal: 600,
          kcalLow: 550,
          kcalHigh: 650,
          proteinG: 30,
          carbG: 60,
          fatG: 20,
          fiberG: 8,
        });
        const that = (body: { month: { date: string; complete: boolean }[] }) =>
          Arr.findFirst(body.month, (day) => day.date === date).pipe(Option.getOrThrow);

        // A lunch alone, under half the day: half written.
        expect(that((yield* Effect.promise(() => read(accessToken))).body).complete).toBe(false);

        for (const mealType of ['breakfast', 'dinner']) {
          yield* Effect.promise(() =>
            request(app.url).post(`/days/${date}/fasted`).set(auth()).send({ mealType, fasted: true }).expect(204),
          );
        }
        expect(that((yield* Effect.promise(() => read(accessToken))).body).complete).toBe(true);

        yield* Effect.promise(() =>
          request(app.url)
            .post(`/days/${date}/fasted`)
            .set(auth())
            .send({ mealType: 'dinner', fasted: false })
            .expect(204),
        );
        expect(that((yield* Effect.promise(() => read(accessToken))).body).complete).toBe(false);
      }),
    ));

  it('reads the weight trend as a rate per week, with its uncertainty', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* Effect.promise(() => read());

        expect(response.body.latestKg).toBeCloseTo(75.16, 1);
        expect(response.body.trend.ratePerWeekKg).toBeLessThan(0);
        expect(response.body.trend.rateErrorKg).toBeGreaterThanOrEqual(0);
      }),
    ));

  it('dates the target as a range around the central date', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* Effect.promise(() => read());
        const { projection } = response.body;

        expect(response.body.noProjection).toBeNull();
        expect(projection.earliest <= projection.onDate).toBe(true);
        expect(projection.latest === null || projection.latest >= projection.onDate).toBe(true);
      }),
    ));

  it('draws the road from the first reading, with its two-kilo steps', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* Effect.promise(() => read());

        // 75 kg on the profile and no target: two kilos down, from 76 at the first reading.
        expect(response.body.target).toEqual({ kg: 73, startKg: 76, startDate: dayOffset(14) });
        expect(response.body.milestones).toEqual([{ kg: 74, reachedOn: null }]);
      }),
    ));

  it('starts the road at the install, not at what Health knew before', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const token = yield* weighed('test-progress-backfill', [80, 79.4, 78.8, 78.2]);
        const response = yield* Effect.promise(() => read(token));
        const today = response.body.month.at(-1).date;

        expect(response.body.startedOn).toBe(today);
        expect(response.body.target).toEqual({ kg: 64, startKg: 78.2, startDate: today });
        expect(response.body.weights).toHaveLength(4);
      }),
    ));

  it('asks for more readings before drawing a road', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const token = yield* weighed('test-progress-few', [70]);
        const response = yield* Effect.promise(() => read(token));

        expect(response.body.projection).toBeNull();
        expect(response.body.noProjection).toBe('few_weights');
        expect(response.body.weighInsMissing).toBe(2);
      }),
    ));

  it('calls a flat month a plateau rather than a far date', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const token = yield* weighed(
          'test-progress-flat',
          Array.from({ length: 21 }, (_, index) => 70 + (index % 2) * 0.2),
        );
        expect((yield* Effect.promise(() => read(token))).body.noProjection).toBe('plateau');
      }),
    ));

  it('says the trend heads the other way instead of giving no date', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const token = yield* weighed(
          'test-progress-up',
          Array.from({ length: 21 }, (_, index) => 70 + index * 0.05),
        );
        expect((yield* Effect.promise(() => read(token))).body.noProjection).toBe('wrong_way');
      }),
    ));

  it('has no road to draw in maintenance', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const token = yield* weighed('test-progress-keep', [70, 70.2, 69.9], { goal: 'maintain' });
        const response = yield* Effect.promise(() => read(token));

        expect(response.body.noProjection).toBe('maintain');
        expect(response.body.target).toBeNull();
        expect(response.body.milestones).toEqual([]);
      }),
    ));

  it('answers with an empty shape for a user who has logged nothing', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const fresh = yield* Effect.promise(() => signInAs(app.url, 'test-progress-2'));
        const response = yield* Effect.promise(() => read(fresh.body.accessToken));

        expect(response.body.weights).toEqual([]);
        expect(response.body.trend).toBeNull();
        expect(response.body.projection).toBeNull();
        expect(response.body.recap).toBeNull();
        expect(response.body.balance).toBeNull();
      }),
    ));

  it('reads last week for the Monday recap, and not a thin one', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const token = yield* weighed(
          'test-progress-recap',
          Array.from({ length: 30 }, (_, index) => 72 - index * 0.05),
        );
        const user = yield* db.query.user
          .findFirst({ where: { email: emailFor('test-progress-recap') } })
          .pipe(Effect.map(requireRow));

        const monday = (yield* Effect.promise(() => read(token))).body.week.days[0].date as string;
        const lastWeek = Array.from({ length: 7 }, (_, offset) =>
          DateTime.makeUnsafe(`${monday}T12:00:00.000Z`).pipe(DateTime.add({ days: offset - 7 }), DateTime.toDateUtc),
        );
        for (const at of lastWeek.slice(0, 5)) {
          yield* db.insert(tables.meal).values({
            userId: user.id,
            eatenAt: at,
            mealType: 'lunch',
            source: 'text',
            status: 'analyzed',
            title: 'Repas',
            totalKcal: 1200,
            kcalLow: 1100,
            kcalHigh: 1300,
            proteinG: 90,
            carbG: 150,
            fatG: 50,
            fiberG: 20,
          });
        }

        const { recap } = (yield* Effect.promise(() => read(token))).body;
        expect(recap.weekOf).toBe(Str.slice(lastWeek[0].toISOString(), 0, 10));
        expect(recap).toMatchObject({ loggedDays: 5, completeDays: 5, averageKcal: 1200 });
        expect(recap.trendDeltaKg).toBeLessThan(0);
        expect(recap.previous).toHaveLength(3);
        // Five logged, two missing: under the gaps threshold, and on budget.
        expect(recap.strength).toBe('on_target');
      }),
    ));

  it('draws the objective the day screen shows, scale correction included', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { accessToken, userId } = yield* seeded('test-progress-objective');
        const auth = authFor(accessToken);
        yield* db.update(tables.user).set({ budgetAdjustKcal: -150 }).where(eq(tables.user.id, userId));

        const progress = yield* Effect.promise(() => read(accessToken));
        const today = progress.body.month.at(-1);
        const day = yield* Effect.promise(() => request(app.url).get(`/days/${today.date}`).set(auth()));

        expect(day.body.adjustKcal).toBe(-150);
        expect(today.budgetKcal).toBe(day.body.budgetKcal);
      }),
    ));
});
