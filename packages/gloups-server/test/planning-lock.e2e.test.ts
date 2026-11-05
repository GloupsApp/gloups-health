import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { eq } from 'drizzle-orm';
import { Data, Effect, Layer } from 'effect';
import { request } from './http';
import { Database } from '../src/db/database';
import * as tables from '../src/db/schema';
import { PlannedMeals } from '../src/planning/application/planned-meals';
import { plannedMealsLayer } from '../src/planning/infrastructure/drizzle-planned-meals';
import { slotContent } from '../src/planning/domain/planned-meal';
import { UserId } from '../src/shared/domain/user-id';
import { startTestApi, type TestApi } from './test-api';

class Abandoned extends Data.TaggedError('Abandoned') {}

describe('withPlanLock', () => {
  let app: TestApi;
  let user: UserId;

  const slot = { date: '2026-09-10', mealType: 'dinner' as const };
  const content = slotContent({ ...slot, title: 'Lentilles', totalKcal: 500, minutes: 30, ingredients: [] });

  const withPlans = <A, E>(use: (plans: PlannedMeals['Service']) => Effect.Effect<A, E>) =>
    Effect.runPromise(
      Effect.service(PlannedMeals).pipe(
        Effect.flatMap(use),
        Effect.provide(plannedMealsLayer.pipe(Layer.provide(Layer.succeed(Database, app.db)))),
      ),
    );

  const rows = () =>
    Effect.runPromise(app.db.select().from(tables.plannedMeal).where(eq(tables.plannedMeal.userId, user)));

  beforeAll(async () => {
    app = await startTestApi();
    const signIn = await request(app.url).post('/auth/anonymous').send({ installationId: 'test-plan-lock-1' });
    user = UserId.make(signIn.body.userId);
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(app.db.delete(tables.user).where(eq(tables.user.id, user)));
    });
  });

  it('undoes every change when the work inside fails', async () => {
    await withPlans((plans) =>
      plans
        .withPlanLock(
          user,
          plans.fillSlot(user, slot, content).pipe(Effect.andThen(Effect.fail(new Abandoned()))),
        )
        .pipe(Effect.flip),
    );

    expect(await rows()).toHaveLength(0);
  });

  it('keeps the changes when the work inside succeeds', async () => {
    await withPlans((plans) => plans.withPlanLock(user, plans.fillSlot(user, slot, content)));

    expect(await rows()).toHaveLength(1);
  });
});
