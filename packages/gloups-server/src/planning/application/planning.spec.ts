import { beforeEach, describe, expect, it } from 'bun:test';
import type { Meal, PlannedMeal, PlannedMealInput } from '@gloups/contracts';
import { Effect, Layer } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import { PlannedMealNotFound, SourceMealNotFound } from '../domain/errors';
import { PlannedMealId, type MealEntry, type SourceMeal } from '../domain/planned-meal';
import { MealJournal } from './meal-journal';
import { PlannedMeals } from './planned-meals';
import { Planning } from './planning';

const user = UserId.make('user-1');
const input: PlannedMealInput = {
  date: '2026-09-10',
  mealType: 'dinner',
  title: 'Lentilles',
  totalKcal: 500,
  minutes: 30,
  ingredients: [],
};

let plans: PlannedMeal[];
let meals: Map<string, Meal>;
let sources: Map<string, SourceMeal>;
let recorded: { entry: MealEntry; now: Date }[];
let locks: number;
let insideLock: boolean;
let changesOutsideLock: number;

function change<A>(run: () => A) {
  return Effect.sync(() => {
    if (!insideLock) changesOutsideLock += 1;
    return run();
  });
}

const memory = Layer.merge(
  Layer.succeed(
    PlannedMeals,
    PlannedMeals.of({
      list: () => Effect.sync(() => plans),
      find: (_, id) => Effect.sync(() => plans.find((plan) => plan.id === id)),
      fillSlot: (_, slot, content) =>
        change(() => {
          plans = plans.filter((plan) => plan.date !== slot.date || plan.mealType !== slot.mealType);
          const plan = { ...content, ...slot, id: `plan-${plans.length + 1}` };
          plans.push(plan);
          return plan;
        }),
      clearUneaten: () =>
        change(() => {
          plans = plans.filter((plan) => plan.doneMealId !== null);
        }),
      remove: (_, id) =>
        change(() => {
          const before = plans.length;
          plans = plans.filter((plan) => plan.id !== id);
          return plans.length < before;
        }),
      markEaten: (_, id, mealId) =>
        change(() => {
          const plan = plans.find((one) => one.id === id);
          if (plan === undefined) return false;
          plans = plans.map((one) => (one.id === id ? { ...one, doneMealId: mealId } : one));
          return true;
        }),
      withPlanLock: (_, effect) =>
        Effect.acquireUseRelease(
          Effect.sync(() => {
            locks += 1;
            insideLock = true;
          }),
          () => effect,
          () =>
            Effect.sync(() => {
              insideLock = false;
            }),
        ),
    }),
  ),
  Layer.succeed(
    MealJournal,
    MealJournal.of({
      find: (_, mealId) => Effect.sync(() => meals.get(mealId)),
      findSource: (_, mealId) => Effect.sync(() => sources.get(mealId)),
      record: (_, entry, now) =>
        Effect.sync(() => {
          recorded.push({ entry, now });
          const meal = { id: `meal-${recorded.length}`, title: entry.title } as Meal;
          meals.set(meal.id, meal);
          return meal;
        }),
    }),
  ),
);

const run = <A, E>(use: (planning: Planning['Service']) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.service(Planning).pipe(
      Effect.flatMap(use),
      Effect.provide(Planning.layer.pipe(Layer.provide(memory))),
    ),
  );

const failure = <A, E>(use: (planning: Planning['Service']) => Effect.Effect<A, E>) =>
  run((planning) => Effect.flip(use(planning)));

beforeEach(() => {
  plans = [];
  meals = new Map();
  sources = new Map();
  recorded = [];
  locks = 0;
  insideLock = false;
  changesOutsideLock = 0;
});

describe('Planning', () => {
  it('keeps one meal per slot', async () => {
    await run((planning) => planning.plan(user, input));
    await run((planning) => planning.plan(user, { ...input, title: 'Soupe' }));

    expect(plans.map((plan) => plan.title)).toEqual(['Soupe']);
  });

  it('plans a meal already eaten from its figures', async () => {
    sources.set('meal-9', { title: 'Soupe', totalKcal: 200, proteinG: 8, carbG: 20, fatG: 6, fiberG: 4 });
    const plan = await run((planning) =>
      planning.planFromMeal(user, { date: input.date, mealType: 'lunch', mealId: 'meal-9' }),
    );

    expect(plan).toMatchObject({ title: 'Soupe', totalKcal: 200, mealType: 'lunch', ingredients: [] });
  });

  it('refuses to plan from a meal it cannot find', async () => {
    const error = await failure((planning) =>
      planning.planFromMeal(user, { date: input.date, mealType: 'lunch', mealId: 'missing' }),
    );

    expect(error).toBeInstanceOf(SourceMealNotFound);
    expect(plans).toHaveLength(0);
  });

  it('refuses to remove a plan it cannot find', async () => {
    const error = await failure((planning) => planning.remove(user, PlannedMealId.make('missing')));

    expect(error).toBeInstanceOf(PlannedMealNotFound);
  });

  it('turns a plan into a meal and links the two', async () => {
    const plan = await run((planning) => planning.plan(user, input));
    const meal = await run((planning) => planning.eaten(user, PlannedMealId.make(plan.id)));

    expect(recorded[0]?.entry.title).toBe('Lentilles');
    expect(recorded[0]?.now).toBeInstanceOf(Date);
    expect(plans[0]?.doneMealId).toBe(meal.id);
  });

  it('logs one meal however many times a plan is eaten', async () => {
    const plan = await run((planning) => planning.plan(user, input));
    const id = PlannedMealId.make(plan.id);
    const first = await run((planning) => planning.eaten(user, id));
    const second = await run((planning) => planning.eaten(user, id));

    expect(second.id).toBe(first.id);
    expect(recorded).toHaveLength(1);
  });

  it('logs the meal again when the one it made was deleted', async () => {
    const plan = await run((planning) => planning.plan(user, input));
    const id = PlannedMealId.make(plan.id);
    const first = await run((planning) => planning.eaten(user, id));
    meals.delete(first.id);
    const second = await run((planning) => planning.eaten(user, id));

    expect(second.id).not.toBe(first.id);
    expect(plans[0]?.doneMealId).toBe(second.id);
  });

  it('refuses to eat a plan it cannot find', async () => {
    const error = await failure((planning) => planning.eaten(user, PlannedMealId.make('missing')));

    expect(error).toBeInstanceOf(PlannedMealNotFound);
    expect(recorded).toHaveLength(0);
  });

  it('changes a plan only under its lock', async () => {
    const plan = await run((planning) => planning.plan(user, input));
    const id = PlannedMealId.make(plan.id);
    await run((planning) => planning.eaten(user, id));
    await run((planning) => planning.clear(user, input.date, input.date));
    await run((planning) => planning.remove(user, id));

    expect(locks).toBe(4);
    expect(changesOutsideLock).toBe(0);
  });
});
