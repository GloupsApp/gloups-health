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
  Effect.runPromise(
    Effect.service(Shopping).pipe(
      Effect.flatMap(use),
      Effect.provide(Shopping.layer.pipe(Layer.provide(memory))),
    ),
  );

beforeEach(() => {
  lines = [];
  waiting = [];
  added = [];
  insideLock = false;
  addedOutsideLock = 0;
});

describe('Shopping', () => {
  it('adds only what is not already waiting, under the plan lock', async () => {
    lines = [
      { name: 'Riz', quantity: null, alternative: null },
      { name: 'Citron', quantity: null, alternative: null },
    ];
    waiting = ['riz'];
    await run((shopping) => shopping.addFromPlanned(user, plan));

    expect(added).toEqual([[{ name: 'Citron', quantity: null, alternative: null }]]);
    expect(addedOutsideLock).toBe(0);
  });

  it('writes nothing when the list already has it all', async () => {
    lines = [{ name: 'Riz', quantity: null, alternative: null }];
    waiting = ['Riz'];
    await run((shopping) => shopping.addFromPlanned(user, plan));

    expect(added).toHaveLength(0);
  });

  it('refuses a planned meal it cannot find', async () => {
    lines = undefined;
    const error = await run((shopping) => Effect.flip(shopping.addFromPlanned(user, plan)));

    expect(error).toBeInstanceOf(PlannedMealNotFound);
  });

  it('refuses to tick or remove a line it cannot find', async () => {
    const missing = ShoppingItemId.make('missing');

    expect(await run((shopping) => Effect.flip(shopping.check(user, missing, true)))).toBeInstanceOf(
      ShoppingItemNotFound,
    );
    expect(await run((shopping) => Effect.flip(shopping.remove(user, missing)))).toBeInstanceOf(
      ShoppingItemNotFound,
    );
  });

  it('ticks a line it can find', async () => {
    const ticked = await run((shopping) => shopping.check(user, ShoppingItemId.make('known'), true));

    expect(ticked.checked).toBe(true);
  });
});
