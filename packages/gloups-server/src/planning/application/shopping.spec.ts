import { beforeEach, describe, expect, it } from 'bun:test';
import type { ShoppingItem } from '@gloups/contracts';
import { Effect, Layer } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import { PlannedMealNotFound, ShoppingItemNotFound } from '../domain/errors';
import { PlannedMealId } from '../domain/planned-meal';
import { ShoppingItemId, type ShoppingLine } from '../domain/shopping';
import { Pantry } from './pantry';
import { PlannedMeals } from './planned-meals';
import { Shopping } from './shopping';
import { ShoppingItems } from './shopping-items';

const user = UserId.make('user-1');
const plan = PlannedMealId.make('plan-1');

const item: ShoppingItem = {
  id: 'known',
  name: 'Riz',
  quantity: null,
  checked: false,
  plannedMealId: null,
  plannedDate: null,
  usedFor: null,
  batchId: null,
  alternative: null,
};

let lines: ShoppingLine[] | undefined;
let waiting: string[];
let added: ShoppingLine[][];
let insideLock: boolean;
let addedOutsideLock: number;

const memory = Layer.mergeAll(
  Layer.succeed(
    ShoppingItems,
    ShoppingItems.of({
      list: () => Effect.succeed([]),
      add: () => Effect.die('unused'),
      plannedLines: () => Effect.sync(() => lines),
      waiting: () => Effect.sync(() => waiting),
      addPlannedLines: (_, __, fresh) =>
        Effect.sync(() => {
          if (!insideLock) addedOutsideLock += 1;
          added.push([...fresh]);
        }),
      check: (_, id, checked) =>
        Effect.succeed(id === 'known' ? { ...item, id, checked } : undefined),
      remove: (_, id) => Effect.succeed(id === 'known'),
      clear: () => Effect.void,
    }),
  ),
  Layer.succeed(Pantry, Pantry.of({ read: () => Effect.succeed([]) })),
  Layer.succeed(
    PlannedMeals,
    PlannedMeals.of({
      list: () => Effect.die('unused'),
      find: () => Effect.die('unused'),
      fillSlot: () => Effect.die('unused'),
      clearUneaten: () => Effect.die('unused'),
      remove: () => Effect.die('unused'),
      markEaten: () => Effect.die('unused'),
      withPlanLock: (_, effect) =>
        Effect.acquireUseRelease(
          Effect.sync(() => {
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
);

const run = <A, E>(use: (shopping: Shopping['Service']) => Effect.Effect<A, E>) =>
  Effect.service(Shopping).pipe(
    Effect.flatMap(use),
    Effect.provide(Shopping.layer.pipe(Layer.provide(memory))),
  );

beforeEach(() => {
  lines = [];
  waiting = [];
  added = [];
  insideLock = false;
  addedOutsideLock = 0;
});

describe('Shopping', () => {
  it('adds only what is not already waiting, under the plan lock', () =>
    Effect.gen(function* () {
      lines = [
        { name: 'Riz', quantity: null, alternative: null },
        { name: 'Citron', quantity: null, alternative: null },
      ];
      waiting = ['riz'];
      yield* run((shopping) => shopping.addFromPlanned(user, plan));

      expect(added).toEqual([[{ name: 'Citron', quantity: null, alternative: null }]]);
      expect(addedOutsideLock).toBe(0);
    }).pipe(Effect.runPromise));

  it('writes nothing when the list already has it all', () =>
    Effect.gen(function* () {
      lines = [{ name: 'Riz', quantity: null, alternative: null }];
      waiting = ['Riz'];
      yield* run((shopping) => shopping.addFromPlanned(user, plan));

      expect(added).toHaveLength(0);
    }).pipe(Effect.runPromise));

  it('refuses a planned meal it cannot find', () =>
    Effect.gen(function* () {
      lines = undefined;
      const error = yield* run((shopping) => Effect.flip(shopping.addFromPlanned(user, plan)));

      expect(error).toBeInstanceOf(PlannedMealNotFound);
    }).pipe(Effect.runPromise));

  it('refuses to tick or remove a line it cannot find', () =>
    Effect.gen(function* () {
      const missing = ShoppingItemId.make('missing');

      const checkError = yield* run((shopping) => Effect.flip(shopping.check(user, missing, true)));
      expect(checkError).toBeInstanceOf(ShoppingItemNotFound);
      const removeError = yield* run((shopping) => Effect.flip(shopping.remove(user, missing)));
      expect(removeError).toBeInstanceOf(ShoppingItemNotFound);
    }).pipe(Effect.runPromise));

  it('ticks a line it can find', () =>
    Effect.gen(function* () {
      const ticked = yield* run((shopping) => shopping.check(user, ShoppingItemId.make('known'), true));

      expect(ticked.checked).toBe(true);
    }).pipe(Effect.runPromise));
});
