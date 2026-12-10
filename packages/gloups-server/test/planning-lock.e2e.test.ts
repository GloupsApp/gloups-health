import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { eq, like } from 'drizzle-orm';
import { Data, Effect, Layer } from 'effect';
import { Database } from '../src/db/database';
import * as tables from '../src/db/schema';
import { PlannedMeals } from '../src/planning/application/planned-meals';
import { plannedMealsLayer } from '../src/planning/infrastructure/drizzle-planned-meals';
import { slotContent } from '../src/planning/domain/planned-meal';
import { UserId } from '../src/shared/domain/user-id';
import { startTestApi, type TestApi } from './test-api';
import { signInAs } from './sign-in';

class Abandoned extends Data.TaggedError('Abandoned') {}

describe('withPlanLock', () => {
  let app: TestApi;

  const slot = { date: '2026-09-10', mealType: 'dinner' as const };
  const content = slotContent({ ...slot, title: 'Lentilles', totalKcal: 500, minutes: 30, ingredients: [] });

  const withPlans = <A, E>(use: (plans: PlannedMeals['Service']) => Effect.Effect<A, E>) =>
    Effect.runPromise(
      Effect.service(PlannedMeals).pipe(
        Effect.flatMap(use),
        Effect.provide(plannedMealsLayer.pipe(Layer.provide(Layer.succeed(Database, app.db)))),
      ),
    );

  const rows = (user: UserId) =>
    Effect.runPromise(app.db.select().from(tables.plannedMeal).where(eq(tables.plannedMeal.userId, user)));

  /** A synthetic person of its own, so no other scenario's plan is in the way. */
  const freshUser = async (label: string) =>
    UserId.make((await signInAs(app.url, `test-plan-lock-${label}`)).body.userId);

  beforeAll(async () => {
    app = await startTestApi();
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(app.db.delete(tables.user).where(like(tables.user.email, 'test-plan-lock-%')));
    });
  });

  it('undoes every change when the work inside fails', async () => {
    const user = await freshUser('fails');
    await withPlans((plans) =>
      plans
        .withPlanLock(
          user,
          plans.fillSlot(user, slot, content).pipe(Effect.andThen(Effect.fail(new Abandoned()))),
        )
        .pipe(Effect.flip),
    );

    expect(await rows(user)).toHaveLength(0);
  });

  it('keeps the changes when the work inside succeeds', async () => {
    const user = await freshUser('succeeds');
    await withPlans((plans) => plans.withPlanLock(user, plans.fillSlot(user, slot, content)));

    expect(await rows(user)).toHaveLength(1);
  });
});
