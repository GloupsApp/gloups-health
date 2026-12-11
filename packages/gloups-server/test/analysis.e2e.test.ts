import { localHour } from '../src/shared/domain/local-hour';
import { insertMeal, instant, requireRow } from './fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { makeTestApi, testEffect, type TestApi } from './test-api';
import { Cause, Clock, DateTime, Effect, Exit, Record } from 'effect';
import { eq, like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Estimation } from '@gloups/contracts';
import type { Database } from '../src/db/database';
import { AgentStub } from './agent-stub';
import { signIn, emailFor } from './sign-in';

const estimation: Estimation = {
  title: 'Poulet curry, riz basmati',
  mealType: 'dinner',
  items: [
    {
      name: 'Riz basmati',
      quantity: 180,
      unit: 'g',
      grams: 180,
      ciqualCode: null,
      hidden: false,
      kcal: 240,
      proteinG: 5,
      carbG: 52,
      fatG: 0.5,
      fiberG: 1.2,
      alcoholG: 0,
      alternatives: [],
      confidence: 0.7,
    },
    {
      name: 'Poulet grillé',
      quantity: 120,
      unit: 'g',
      grams: 120,
      ciqualCode: null,
      hidden: false,
      kcal: 198,
      proteinG: 36,
      carbG: 0,
      fatG: 4.5,
      fiberG: 1.2,
      alcoholG: 0,
      alternatives: [],
      confidence: 0.8,
    },
    {
      name: 'Sauce curry coco',
      quantity: 2,
      unit: 'c. à s.',
      grams: 0,
      ciqualCode: null,
      hidden: false,
      kcal: 128,
      proteinG: 1,
      carbG: 4,
      fatG: 12,
      fiberG: 1.2,
      alcoholG: 0,
      alternatives: [],
      confidence: 0.5,
    },
  ],
  uncertainty: 0.11,
  notFood: false,
  scale: '',
};

describe('analysis', () => {
  let app: TestApi;
  let db: Database['Service'];
  let claude: AgentStub;

  beforeAll(
    testEffect(function* () {
      claude = new AgentStub();
      claude.next = estimation;
      app = yield* makeTestApi({ agent: claude });
      db = app.db;
    }),
  );

  afterAll(
    testEffect(function* () {
      yield* app?.closeEffect(
        Effect.gen(function* () {
          yield* db.delete(tables.user).where(like(tables.user.email, 'test-analysis-%'));
          yield* db.delete(tables.analysisCache);
        }),
      ) ?? Effect.void;
    }),
  );

  /** A synthetic person of its own, with the whole free quota, and the model back on its usual answer. */
  const freshUser = Effect.fnUntraced(function* (label: string) {
    claude.next = estimation;
    const { accessToken, userId } = (yield* signIn(app.url, `test-analysis-${label}`)).body;
    const analyse = (text: string) =>
      request(app.url)
        .post('/analysis/text')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ text, eatenAt: '2026-09-10T19:20:00.000Z' });
    return { accessToken, userId, analyse };
  });

  /** Counts analyses as already answered today, as the quota reads them. */
  const alreadyUsed = Effect.fnUntraced(function* (userId: string, quotaUsed: number) {
    const now = yield* DateTime.now;
    const today = now.pipe(DateTime.startOf('day'), DateTime.toDateUtc);
    yield* db.update(tables.user).set({ quotaDate: today, quotaUsed }).where(eq(tables.user.id, userId));
  });

  /**
   * Empties the shared answers, for a scenario that needs its first question
   * to reach the model whatever another scenario asked before.
   */
  const forgetCachedAnswers = () => db.delete(tables.analysisCache);

  /** A person who drinks a Nesquik hot chocolate, paid so the quota never stands in the way. */
  const withNesquikHabit = Effect.fnUntraced(function* (label: string) {
    const person = yield* freshUser(label);
    yield* db.update(tables.user).set({ tier: 'paid' }).where(eq(tables.user.id, person.userId));
    yield* insertMeal(
      db,
      {
        userId: person.userId,
        eatenAt: instant('2026-09-08T07:30:00.000Z'),
        mealType: 'breakfast',
        source: 'text',
        status: 'analyzed',
        title: 'Chocolat chaud au lait demi-écrémé',
        totalKcal: 188,
        kcalLow: 188,
        kcalHigh: 188,
      },
      [
        {
          name: 'Chocolat en poudre Nesquik',
          quantity: 20,
          unit: 'g',
          grams: 20,
          hidden: false,
          kcal: 78,
          proteinG: 2,
          carbG: 16,
          fatG: 1,
          fiberG: 1.5,
          alcoholG: 0,
          alternatives: [],
          confidence: 1,
          position: 0,
        },
      ],
    );
    return person;
  });

  it(
    'rejects invalid quota configuration before listening',
    testEffect(function* () {
      const started = yield* Effect.exit(
        makeTestApi({ agent: claude, overrides: { GLOUPS_FREE_ANALYSES_PER_DAY: 'invalid' } }),
      );
      if (Exit.isSuccess(started)) {
        yield* started.value.closeEffect();
        return yield* Effect.die(new Error('API started with an invalid quota'));
      }
      expect(String(Cause.squash(started.cause))).toContain('GLOUPS_FREE_ANALYSES_PER_DAY');
    }),
  );

  it(
    'turns a sentence into a meal whose total matches its own items',
    testEffect(function* () {
      const { analyse } = yield* freshUser('sentence');
      // Another scenario may have asked the same words of a person with no history.
      yield* forgetCachedAnswers();
      const response = yield* analyse('poulet curry avec du riz').expect(201);

      expect(response.body.meal.title).toBe('Poulet curry, riz basmati');
      expect(response.body.meal.totalKcal).toBe(566);
      expect(response.body.meal.kcalLow).toBe(504);
      expect(response.body.meal.kcalHigh).toBe(628);
      expect(response.body.meal.items).toHaveLength(3);
      expect(response.body.meal.mealType).toBe('dinner');
      expect(response.body.cached).toBe(false);
    }),
  );

  it(
    'spends one analysis of the free quota',
    testEffect(function* () {
      const { userId, analyse } = yield* freshUser('spend');
      yield* alreadyUsed(userId, 1);
      const response = yield* analyse('deux oeufs sur le plat').expect(201);
      expect(response.body.quota.remaining).toBe(1);
    }),
  );

  it(
    'asks again once the person has a history the prompt carries',
    testEffect(function* () {
      const { analyse } = yield* freshUser('again');
      yield* analyse('poulet curry avec du riz').expect(201);
      // The first meal made the dish a habit, so the prompt is no longer the
      // one that was cached: the same words are a different question now.
      const before = claude.calls;
      const response = yield* analyse('poulet curry avec du riz').expect(201);

      expect(response.body.cached).toBe(false);
      expect(claude.calls).toBe(before + 1);
    }),
  );

  it(
    'refuses once the daily quota is spent',
    testEffect(function* () {
      const { userId, analyse } = yield* freshUser('spent');
      yield* alreadyUsed(userId, 3);
      const response = yield* analyse('une banane').expect(403);
      expect(response.body.code).toBe('quota_exhausted');
      expect(typeof response.body.resetsAt).toBe('string');
    }),
  );

  it(
    'gives the attempt back when the model fails',
    testEffect(function* () {
      const session = yield* signIn(app.url, 'test-analysis-2');
      const token = session.body.accessToken;

      claude.failNext = true;
      yield* request(app.url)
        .post('/analysis/text')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'un plat qui va echouer' })
        .expect(500);

      const after = yield* request(app.url)
        .post('/analysis/text')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'un plat qui va marcher' })
        .expect(201);

      expect(after.body.quota.remaining).toBe(2);
    }),
  );

  it(
    'files a breakfast noted at noon in the morning, beside the one already there',
    testEffect(function* () {
      const session = yield* signIn(app.url, 'test-analysis-late');
      const token = session.body.accessToken;

      // Noon on the clock of the machine running the test.
      const local = { timeZone: DateTime.zoneMakeLocal(), adjustForTimeZone: true };
      const noon = DateTime.makeZonedUnsafe({ year: 2026, month: 9, day: 10, hour: 12, minute: 5 }, local);
      const breakfast: Estimation = {
        ...estimation,
        title: 'Chocolat chaud, tartines',
        mealType: 'breakfast',
        items: [estimation.items[0]],
      };

      claude.next = breakfast;
      const first = yield* request(app.url)
        .post('/analysis/text')
        .set({ Authorization: `Bearer ${token}` })
        .send({ text: 'un chocolat chaud et deux tartines', eatenAt: DateTime.formatIso(noon) })
        .expect(201);

      // Nothing known about this person's hours yet, so the usual breakfast hour.
      const placed = instant(first.body.meal.eatenAt);
      // Before onboarding, the person's clock is Paris.
      expect(localHour(placed, 'Europe/Paris')).toBe(8);
      expect(first.body.meal.mealType).toBe('breakfast');

      claude.next = { ...breakfast, title: 'Un yaourt', items: [estimation.items[1]] };
      const second = yield* request(app.url)
        .post('/analysis/text')
        .set({ Authorization: `Bearer ${token}` })
        .send({
          text: 'et un yaourt',
          eatenAt: DateTime.formatIso(
            DateTime.makeZonedUnsafe({ year: 2026, month: 9, day: 10, hour: 12, minute: 40 }, local),
          ),
        })
        .expect(201);

      // Its own meal, filed in the morning it belongs to: the screen groups the
      // two under one heading rather than the database folding them together.
      expect(second.body.meal.id).not.toBe(first.body.meal.id);
      expect(second.body.meal.mealType).toBe('breakfast');
      const filed = DateTime.makeZonedUnsafe(second.body.meal.eatenAt, { timeZone: DateTime.zoneMakeLocal() });
      expect(DateTime.getPart(filed, 'hour')).toBeLessThan(11);

      claude.next = estimation;
    }),
  );

  it(
    'stops the whole house at the ceiling, not at one person quota',
    testEffect(function* () {
      const restricted = yield* makeTestApi({ agent: claude, overrides: { GLOUPS_DAILY_ANALYSES_MAX: '1' } });
      yield* Effect.gen(function* () {
        const session = yield* signIn(restricted.url, 'test-analysis-house');

        // One analysis already answered today, and a ceiling of one for everyone.
        const now = yield* DateTime.now;
        const date = now.pipe(DateTime.startOf('day'), DateTime.toDateUtc);
        yield* db
          .update(tables.user)
          .set({ quotaDate: date, quotaUsed: 1 })
          .where(eq(tables.user.id, session.body.userId));

        yield* request(restricted.url)
          .post('/analysis/text')
          .set({ Authorization: `Bearer ${session.body.accessToken}` })
          .send({ text: 'une pomme', eatenAt: DateTime.formatIso(now) })
          .expect(503);
      }).pipe(Effect.ensuring(restricted.closeEffect()));
    }),
  );

  it(
    'rejects an empty description',
    testEffect(function* () {
      const { accessToken } = yield* freshUser('empty');
      yield* request(app.url)
        .post('/analysis/text')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ text: '' })
        .expect(400);
    }),
  );

  it(
    'hands the model what this person already eats when the words match',
    testEffect(function* () {
      const { accessToken } = yield* withNesquikHabit('habits');
      yield* request(app.url)
        .post('/analysis/text')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ text: 'un chocolat chaud', eatenAt: '2026-09-10T07:30:00.000Z' })
        .expect(201);

      expect(claude.lastPrompt).toContain("Ce que cette personne mange d'habitude");
      expect(claude.lastPrompt).toContain('Chocolat en poudre Nesquik: 20 g, 78 kcal');
    }),
  );

  it(
    'keeps one person habits out of another person estimate',
    testEffect(function* () {
      yield* withNesquikHabit('habits-kept');
      const other = yield* signIn(app.url, 'test-analysis-other');

      yield* request(app.url)
        .post('/analysis/text')
        .set('Authorization', `Bearer ${other.body.accessToken}`)
        .send({ text: 'un chocolat chaud', eatenAt: '2026-09-10T07:30:00.000Z' })
        .expect(201);

      expect(claude.lastPrompt).not.toContain('Nesquik');
    }),
  );

  it(
    'lets two people share one answer when neither prompt carries anything personal',
    testEffect(function* () {
      const { accessToken } = yield* freshUser('share');
      const other = yield* signIn(app.url, 'test-analysis-3');
      // The first of the two has to be the one that asks the model.
      yield* forgetCachedAnswers();

      const before = claude.calls;
      const sentence = { text: 'une tranche de pain complet', eatenAt: '2026-09-11T16:00:00.000Z' };

      const first = yield* request(app.url)
        .post('/analysis/text')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(sentence)
        .expect(201);

      const second = yield* request(app.url)
        .post('/analysis/text')
        .set('Authorization', `Bearer ${other.body.accessToken}`)
        .send(sentence)
        .expect(201);

      // One call for two people, and the same plate cannot come back at two
      // different figures.
      expect(claude.calls).toBe(before + 1);
      expect(second.body.cached).toBe(true);
      expect(second.body.meal.totalKcal).toBe(first.body.meal.totalKcal);
    }),
  );

  it(
    'parts the two as soon as one of them has corrected something',
    testEffect(function* () {
      const { accessToken, userId } = yield* freshUser('parts');
      const sentence = { text: 'une tranche de pain complet', eatenAt: '2026-09-11T16:00:00.000Z' };
      // The answer this person shares with anyone else who said the same.
      yield* request(app.url)
        .post('/analysis/text')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(sentence)
        .expect(201);
      yield* db.insert(tables.correction).values({ userId, text: 'mes tranches font 50 g' });

      const before = claude.calls;
      yield* request(app.url)
        .post('/analysis/text')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ text: 'une tranche de pain complet', eatenAt: '2026-09-11T16:00:00.000Z' })
        .expect(201);

      expect(claude.calls).toBe(before + 1);
    }),
  );
  it(
    'replaces a cached answer the schema has outgrown',
    testEffect(function* () {
      const fresh = yield* signIn(app.url, 'test-analysis-stale');
      const token = fresh.body.accessToken as string;

      const said = 'une part de tarte aux pommes tiede';
      yield* request(app.url)
        .post('/analysis/text')
        .set({ Authorization: `Bearer ${token}` })
        .send({ text: said })
        .expect(201);

      // A row written before the schema gained a field reads as a miss, and the
      // answer that replaces it has to be allowed to land on top of it.
      const row = yield* Effect.map(db.query.analysisCache.findFirst({ orderBy: { createdAt: 'desc' } }), requireRow);
      const outdated = Record.remove(row.result as Record<string, unknown>, 'scale');
      yield* db.update(tables.analysisCache).set({ result: outdated }).where(eq(tables.analysisCache.hash, row.hash));

      const again = yield* request(app.url)
        .post('/analysis/text')
        .set({ Authorization: `Bearer ${token}` })
        .send({ text: said })
        .expect(201);

      expect(again.body.cached).toBe(false);
      expect(again.body.meal.totalKcal).toBeGreaterThan(0);
    }),
  );
});

describe('an answer in the wrong shape', () => {
  const analyseAfter = Effect.fnUntraced(function* (badAnswers: number) {
    const agent = new AgentStub();
    agent.next = estimation;
    const answer = agent.run.bind(agent);
    let bad = badAnswers;
    agent.run = <T>(prompt: Parameters<AgentStub['run']>[0]) =>
      Effect.suspend(() => {
        if (bad === 0) return answer<T>(prompt);
        bad -= 1;
        agent.calls += 1;
        return Effect.succeed({ parsed: { title: 'sans items' } as T, model: agent.model });
      });
    const api = yield* makeTestApi({ agent });
    const millis = yield* Clock.currentTimeMillis;
    const label = `analysis-shape-${badAnswers}-${millis}`;
    return yield* Effect.gen(function* () {
      const session = yield* signIn(api.url, label);
      const { status } = yield* request(api.url)
        .post('/analysis/text')
        .set('Authorization', `Bearer ${session.body.accessToken}`)
        .send({ text: `un repas ${label}` });
      return { status, calls: agent.calls };
    }).pipe(
      Effect.ensuring(
        api
          .closeEffect(
            Effect.gen(function* () {
              yield* api.db.delete(tables.user).where(eq(tables.user.email, emailFor(label)));
              yield* api.db.delete(tables.analysisCache);
            }),
          )
          .pipe(Effect.orDie),
      ),
    );
  });

  it(
    'asks once more before the person sees an error',
    testEffect(function* () {
      expect(yield* analyseAfter(1)).toEqual({ status: 201, calls: 2 });
    }),
  );

  it(
    'gives up after one more try',
    testEffect(function* () {
      expect(yield* analyseAfter(2)).toEqual({ status: 500, calls: 2 });
    }),
  );
});
