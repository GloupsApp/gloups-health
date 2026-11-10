import { beforeEach, describe, expect, it } from 'bun:test';
import type { DaySummary, Meal } from '@gloups/contracts';
import { Effect, Layer } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import { InvalidTipAction } from '../domain/tips';
import { TipJournal, TipWriter, type MealToTip } from './tip-ports';
import { TipMealNotFound, Tips } from './tips';

const user = UserId.make('user-1');
const line = { id: 'a', name: 'Riz', quantity: 200, unit: 'g', kcal: 400, proteinG: 20, hidden: false, alternatives: [] };
const stored: MealToTip = {
  eatenAt: new Date(),
  title: 'Déjeuner',
  totalKcal: 400,
  status: 'analyzed',
  items: [line],
  goal: 'lose',
  timeZone: 'Europe/Paris',
};

let meal: MealToTip | undefined;
let asked: number;
let calls: string[];

const edit = (name: string) =>
  Effect.sync(() => {
    calls.push(name);
    return { id: 'meal-1' } as Meal;
  });

const memory = Layer.merge(
  Layer.succeed(
    TipJournal,
    TipJournal.of({
      meal: () => Effect.sync(() => meal),
      day: () => Effect.succeed({} as DaySummary),
      removeItem: () => edit('remove'),
      resize: () => edit('resize'),
      swapItem: () => edit('swap'),
    }),
  ),
  Layer.succeed(
    TipWriter,
    TipWriter.of({
      write: () =>
        Effect.sync(() => {
          asked += 1;
          return [];
        }),
    }),
  ),
);

const run = <A, E>(use: (tips: Tips['Service']) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.service(Tips).pipe(
      Effect.flatMap(use),
      Effect.provide(Tips.layer.pipe(Layer.provide(memory))),
    ),
  );

beforeEach(() => {
  meal = stored;
  asked = 0;
  calls = [];
});

describe('Tips.suggest', () => {
  it('refuses a meal it cannot find', async () => {
    meal = undefined;

    expect(await run((tips) => Effect.flip(tips.suggest(user, 'meal-1', 'fr')))).toBeInstanceOf(TipMealNotFound);
  });

  it('asks the model nothing about a meal still being analysed', async () => {
    meal = { ...stored, status: 'pending' };

    expect(await run((tips) => tips.suggest(user, 'meal-1', 'fr'))).toEqual([]);
    expect(asked).toBe(0);
  });

  it('never proposes to trim fat that was only assumed', async () => {
    meal = { ...stored, items: [{ ...line, hidden: true }] };

    expect(await run((tips) => tips.suggest(user, 'meal-1', 'fr'))).toEqual([]);
    expect(asked).toBe(0);
  });
});

describe('Tips.apply', () => {
  it('routes each gesture to the journal', async () => {
    await run((tips) => tips.apply(user, 'meal-1', { kind: 'remove', itemId: 'a' }));
    await run((tips) => tips.apply(user, 'meal-1', { kind: 'resize', itemId: 'a', quantity: 100 }));
    await run((tips) => tips.apply(user, 'meal-1', { kind: 'swap', itemId: 'a', name: 'Vin' }));

    expect(calls).toEqual(['remove', 'resize', 'swap']);
  });

  it('refuses a gesture missing what it needs', async () => {
    const error = await run((tips) => Effect.flip(tips.apply(user, 'meal-1', { kind: 'resize', itemId: 'a' })));

    expect(error).toBeInstanceOf(InvalidTipAction);
  });
});
