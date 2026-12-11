import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { eq, like } from 'drizzle-orm';
import { Effect, Layer, Schema } from 'effect';
import { Database } from '../src/db/database';
import * as tables from '../src/db/schema';
import { PlannedMeals } from '../src/planning/application/planned-meals';
import { plannedMealsLayer } from '../src/planning/infrastructure/drizzle-planned-meals';
import { slotContent } from '../src/planning/domain/planned-meal';
import { UserId } from '../src/shared/domain/user-id';
import { startTestApi, type TestApi } from './test-api';
import { signInAs } from './sign-in';

class Abandoned extends Schema.TaggedError<Abandoned, { readonly brand: unique symbol }>()('Abandoned', {}) {}

describe('withPlanLock', () => {
  let app: TestApi;

  const slot = { date: '2026-09-10', mealType: 'dinner' as const };
  const content = slotContent({ ...slot, title: 'Lentilles', totalKcal: 500, minutes: 30, ingredients: [] });

  const withPlans = <A, E>(use: (plans: PlannedMeals['Service']) => Effect.Effect<A, E>) =>
    Effect.gen(function* () {
      const plans = yield* PlannedMeals;
      return yield* use(plans);
    }).pipe(Effect.provide(plannedMealsLayer.pipe(Layer.provide(Layer.succeed(Database, app.db)))));

  const rows = (user: UserId) => app.db.select().from(tables.plannedMeal).where(eq(tables.plannedMeal.userId, user));

  /** A synthetic person of its own, so no other scenario's plan is in the way. */
  const freshUser = Effect.fnUntraced(function* (label: string) {
    const signIn = yield* Effect.promise(() => signInAs(app.url, `test-plan-lock-${label}`));
    return UserId.make(signIn.body.userId);
  });

  beforeAll(() =>
    Effect.runPromise(
      Effect.gen(function* () {
        app = yield* Effect.promise(() => startTestApi());
      }),
    ),
  );

  afterAll(() =>
    app?.close(() =>
      Effect.runPromise(
        app.db.delete(tables.user).where(like(tables.user.email, 'test-plan-lock-%')).pipe(Effect.asVoid),
      ),
    ),
  );

  it('undoes every change when the work inside fails', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const user = yield* freshUser('fails');
        yield* withPlans((plans) =>
          plans
            .withPlanLock(
              user,
              plans.fillSlot(user, slot, content).pipe(Effect.andThen(Effect.fail(Abandoned.make({})))),
            )
            .pipe(Effect.flip),
        );

        const left = yield* rows(user);
        expect(left).toHaveLength(0);
      }),
    ));

  it('keeps the changes when the work inside succeeds', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const user = yield* freshUser('succeeds');
        yield* withPlans((plans) => plans.withPlanLock(user, plans.fillSlot(user, slot, content)));

        const kept = yield* rows(user);
        expect(kept).toHaveLength(1);
      }),
    ));
});
