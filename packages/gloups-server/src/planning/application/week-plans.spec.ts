import { beforeEach, describe, expect, it } from 'bun:test';
import type { DaySummary, PlannedMeal, WeekMeal, WeekRequest } from '@gloups/contracts';
import { Array as Arr, Effect, Layer } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import { WeekFull, WeekNotWritten } from '../domain/errors';
import type { ShoppingLine } from '../domain/shopping';
import { CoachAllowance } from './coach-allowance';
import { CookingContext } from './cooking-context';
import { PlannedMeals } from './planned-meals';
import { ShoppingItems } from './shopping-items';
import { WeekPlans, type WeekEvent } from './week-plans';
import { WeekWriter } from './week-writer';

const user = UserId.make('user-1');
const request: WeekRequest = { slots: [{ date: '2030-09-10', mealType: 'dinner' }] };

const summary = (remainingKcal: number) =>
  ({
    budgetKcal: 2000,
    remainingKcal,
    plannedKcal: 0,
    planned: [],
    meals: [],
    fasted: [],
    protein: { targetG: 100 },
    carb: { targetG: 250 },
    fat: { targetG: 70 },
    fiber: { targetG: 30 },
  }) as unknown as DaySummary;

const meal = (slot: number, totalKcal: number, extra: Partial<WeekMeal> = {}) =>
  ({
    slot,
    title: 'Lentilles',
    totalKcal,
    proteinG: 30,
    carbG: 50,
    fatG: 15,
    fiberG: 8,
    minutes: 30,
    ingredients: [{ name: 'Lentilles', quantity: null, alternative: null }],
    why: 'Parce que.',
    steps: [],
    ...extra,
  }) as WeekMeal;

let remaining: number;
let streamed: WeekMeal[];
let whole: WeekMeal[] | null;
let broken: boolean;
let waiting: string[];
let planned: string[];
let bought: ShoppingLine[][];
let consumed: number;
let released: number;
let events: WeekEvent[];

const memory = Layer.mergeAll(
  Layer.succeed(
    CoachAllowance,
    CoachAllowance.of({
      consume: () =>
        Effect.sync(() => {
          consumed += 1;
          return { used: 1, limit: 3, remaining: 2 };
        }),
      release: () =>
        Effect.sync(() => {
          released += 1;
        }),
    }),
  ),
  Layer.succeed(
    CookingContext,
    CookingContext.of({
      read: () => Effect.die('unused'),
      readDays: () =>
        Effect.sync(() => ({
          kitchen: { pantry: ['sel'], novelty: false } as never,
          skipped: [],
          timeZone: 'Europe/Paris',
          summaries: [summary(remaining)],
          recentTitles: [],
        })),
    }),
  ),
  Layer.succeed(
    PlannedMeals,
    PlannedMeals.of({
      list: () => Effect.die('unused'),
      find: () => Effect.die('unused'),
      fillSlot: (_, slot, content) =>
        Effect.sync(() => {
          planned.push(content.title);
          return { ...content, ...slot, id: `plan-${planned.length}` } satisfies PlannedMeal;
        }),
      clearUneaten: () => Effect.die('unused'),
      remove: () => Effect.die('unused'),
      markEaten: () => Effect.die('unused'),
      withPlanLock: (_, effect) => effect,
    }),
  ),
  Layer.succeed(
    ShoppingItems,
    ShoppingItems.of({
      list: () => Effect.die('unused'),
      add: () => Effect.die('unused'),
      plannedLines: () => Effect.die('unused'),
      waiting: () => Effect.sync(() => waiting),
      addPlannedLines: (_, __, lines) =>
        Effect.sync(() => {
          bought.push([...lines]);
        }),
      check: () => Effect.die('unused'),
      remove: () => Effect.die('unused'),
      clear: () => Effect.die('unused'),
    }),
  ),
  Layer.succeed(
    WeekWriter,
    WeekWriter.of({
      write: (_, onMeal) =>
        broken
          ? Effect.die('model down')
          : Effect.forEach(streamed, onMeal, { concurrency: 1, discard: true }).pipe(
              Effect.andThen(Effect.sync(() => whole)),
            ),
    }),
  ),
);

const run = <A, E>(use: (week: WeekPlans['Service']) => Effect.Effect<A, E>) =>
  Effect.service(WeekPlans).pipe(
    Effect.flatMap(use),
    Effect.provide(WeekPlans.layer.pipe(Layer.provide(memory))),
  );

const emit = (event: WeekEvent) =>
  Effect.sync(() => {
    events.push(event);
  });

beforeEach(() => {
  remaining = 2000;
  streamed = [];
  whole = [];
  waiting = [];
  planned = [];
  bought = [];
  consumed = 0;
  released = 0;
  broken = false;
  events = [];
});

describe('WeekPlans', () => {
  it('plans each meal as it is written and hands it over', () =>
    Effect.gen(function* () {
      streamed = [meal(0, 500)];
      yield* run((week) => week.plan(user, request, 'fr', emit));

      expect(Arr.map(events, ({ type }) => type)).toEqual(['started', 'meal', 'done']);
      expect(bought).toEqual([[{ name: 'Lentilles', quantity: null, alternative: null }]]);
    }).pipe(Effect.runPromise));

  it('asks nothing of a week with no room, and spends no question', () =>
    Effect.gen(function* () {
      remaining = 0;
      const error = yield* run((week) => Effect.flip(week.plan(user, request, 'fr', emit)));

      expect(error).toBeInstanceOf(WeekFull);
      expect(consumed).toBe(0);
      expect(events).toEqual([]);
    }).pipe(Effect.runPromise));

  it('refuses a meal that does not fit its slot', () =>
    Effect.gen(function* () {
      streamed = [meal(0, 1900)];
      yield* run((week) => week.plan(user, request, 'fr', emit));

      expect(planned).toEqual([]);
    }).pipe(Effect.runPromise));

  it('keeps one meal per slot and ignores a slot that does not exist', () =>
    Effect.gen(function* () {
      streamed = [meal(0, 500), meal(0, 450), meal(7, 500)];
      yield* run((week) => week.plan(user, request, 'fr', emit));

      expect(planned).toHaveLength(1);
    }).pipe(Effect.runPromise));

  it('does not buy what is already waiting', () =>
    Effect.gen(function* () {
      waiting = ['lentilles'];
      streamed = [meal(0, 500)];
      yield* run((week) => week.plan(user, request, 'fr', emit));

      expect(bought).toEqual([]);
    }).pipe(Effect.runPromise));

  it('falls back on the whole answer when nothing came through the stream', () =>
    Effect.gen(function* () {
      whole = [meal(0, 500)];
      yield* run((week) => week.plan(user, request, 'fr', emit));

      expect(planned).toHaveLength(1);
    }).pipe(Effect.runPromise));

  it('gives the question back when nothing can be read', () =>
    Effect.gen(function* () {
      whole = null;
      const error = yield* run((week) => Effect.flip(week.plan(user, request, 'fr', emit)));

      expect(error).toBeInstanceOf(WeekNotWritten);
      expect(released).toBe(1);
    }).pipe(Effect.runPromise));

  it('gives the question back when the model breaks', () =>
    Effect.gen(function* () {
      broken = true;
      yield* run((week) => Effect.exit(week.plan(user, request, 'fr', emit)));

      expect(planned).toEqual([]);
      expect(released).toBe(1);
    }).pipe(Effect.runPromise));

  it('keeps what came through even if the whole answer cannot be read', () =>
    Effect.gen(function* () {
      streamed = [meal(0, 500)];
      whole = null;
      yield* run((week) => week.plan(user, request, 'fr', emit));

      expect(planned).toHaveLength(1);
      expect(released).toBe(0);
      expect(events.at(-1)?.type).toBe('done');
    }).pipe(Effect.runPromise));
});
