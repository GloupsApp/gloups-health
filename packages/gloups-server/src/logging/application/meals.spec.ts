import { UnexpectedFailure } from '../../shared/domain/refusals';
import { beforeEach, describe, expect, it } from 'bun:test';
import type { Estimation, FavoriteLine, Meal } from '@gloups/contracts';
import { Effect, Layer } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import {
  AlternativeNotFound,
  ItemNotFound,
  ItemNotMeasurable,
  LastItem,
  MealNotFound,
  MealUpstream,
  NotFood,
  NothingMeasured,
  WholeMeal,
} from '../domain/errors';
import type { StoredLine, StoredMeal } from '../domain/meal';
import { MealAllowance, MealEstimator, MealPhotos } from './meal-neighbours';
import { MealRecords } from './meal-records';
import { Meals } from './meals';

const user = UserId.make('user-1');
const now = new Date(Date.UTC(2026, 8, 10, 12));

const line = (id: string, extra: Partial<StoredLine> = {}): StoredLine => ({
  id,
  name: id,
  quantity: 100,
  unit: 'g',
  grams: 100,
  hidden: false,
  kcal: 200,
  proteinG: 10,
  carbG: 20,
  fatG: 5,
  fiberG: 2,
  alcoholG: 0,
  alternatives: null,
  confidence: 1,
  photoId: null,
  position: 0,
  ...extra,
});

const stored = (items: StoredLine[], extra: Partial<StoredMeal> = {}): StoredMeal => ({
  id: 'meal-1',
  eatenAt: now,
  mealType: 'lunch',
  source: 'photo',
  status: 'analyzed',
  title: 'Déjeuner',
  totalKcal: 400,
  kcalLow: 300,
  kcalHigh: 500,
  proteinG: 20,
  carbG: 40,
  fatG: 10,
  fiberG: 4,
  alcoholG: 0,
  model: null,
  scale: 'une assiette',
  scaleFactor: 1,
  eatenShare: 1,
  items,
  photos: [],
  ...extra,
});

const food: FavoriteLine = {
  name: 'Naan',
  quantity: 1,
  unit: 'pièce',
  grams: 90,
  hidden: false,
  kcal: 260,
  proteinG: 8,
  carbG: 45,
  fatG: 5,
  fiberG: 2,
  alcoholG: 0,
};

const meal = { id: 'meal-1' } as Meal;
const refused = new MealUpstream({ cause: new UnexpectedFailure({ cause: 'quota spent' }) });

let found: StoredMeal | undefined;
let limit: number | null;
let consumeFails: boolean;
let foods: FavoriteLine[] | null;
let estimatorFails: boolean;
let calls: string[];

const note = (name: string) =>
  Effect.sync(() => {
    calls.push(name);
  });
const written = (name: string) => note(name).pipe(Effect.as(meal));

const memory = Layer.mergeAll(
  Layer.succeed(
    MealRecords,
    MealRecords.of({
      alreadyLogged: () => Effect.succeed(null),
      timeZone: () => Effect.succeed('Europe/Paris'),
      recent: () => Effect.succeed([]),
      find: () => Effect.sync(() => found),
      photoKey: () => Effect.undefined,
      remove: () => note('remove'),
      place: () => Effect.succeed(now),
      insert: () => written('insert'),
      update: () => written('update'),
      changeLine: () => written('changeLine'),
      addLines: () => written('addLines'),
      removeLines: () => written('removeLines'),
      settleHidden: () => written('settleHidden'),
      split: () => note('split').pipe(Effect.as({ left: meal, taken: meal })),
      rewrite: () => written('rewrite'),
      replaceEstimation: () => written('replaceEstimation'),
      noteCorrection: () => note('noteCorrection'),
      notePortionFix: () => note('notePortionFix'),
    }),
  ),
  Layer.succeed(
    MealAllowance,
    MealAllowance.of({
      peek: () => Effect.sync(() => ({ used: 1, limit, remaining: limit })),
      consume: () =>
        consumeFails
          ? Effect.fail(refused)
          : note('consume').pipe(Effect.andThen(Effect.sync(() => ({ used: 2, limit, remaining: limit })))),
      release: () => note('release'),
    }),
  ),
  Layer.succeed(
    MealEstimator,
    MealEstimator.of({
      foods: () => (estimatorFails ? Effect.fail(refused) : Effect.sync(() => foods)),
      correction: () => (estimatorFails ? Effect.fail(refused) : Effect.succeed({} as Estimation)),
    }),
  ),
  Layer.succeed(
    MealPhotos,
    MealPhotos.of({
      read: () => note('readPhoto').pipe(Effect.as(undefined)),
      remove: (key) => note(`removePhoto ${key}`),
    }),
  ),
);

const run = <A, E>(use: (meals: Meals['Service']) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.service(Meals).pipe(
      Effect.flatMap(use),
      Effect.provide(Meals.layer.pipe(Layer.provide(memory))),
    ),
  );

const failure = <A, E>(use: (meals: Meals['Service']) => Effect.Effect<A, E>) =>
  run((meals) => Effect.flip(use(meals)));

beforeEach(() => {
  found = stored([line('a'), line('b', { position: 1 })]);
  limit = 3;
  consumeFails = false;
  foods = [food];
  estimatorFails = false;
  calls = [];
});

describe('analyses', () => {
  it('spends nothing to add known values', async () => {
    await run((meals) => meals.addItems(user, 'meal-1', { items: [food] }, 'fr'));

    expect(calls).toEqual(['addLines']);
  });

  it('spends an analysis to read a sentence', async () => {
    await run((meals) => meals.addItems(user, 'meal-1', { text: 'un naan' }, 'fr'));

    expect(calls).toEqual(['consume', 'addLines']);
  });

  it('gives the analysis back when the sentence names no food', async () => {
    foods = null;
    const error = await failure((meals) => meals.addItems(user, 'meal-1', { text: 'bonjour' }, 'fr'));

    expect(error).toBeInstanceOf(NotFood);
    expect(calls).toEqual(['consume', 'release']);
  });

  it('gives the analysis back when the model fails, keeping the failure whole', async () => {
    estimatorFails = true;
    const error = await failure((meals) => meals.correct(user, 'meal-1', 'plus de riz', 'fr'));

    expect(error).toBe(refused);
    expect(calls).toEqual(['consume', 'release']);
  });

  it('gives nothing back to someone without a limit', async () => {
    limit = null;
    estimatorFails = true;
    await failure((meals) => meals.correct(user, 'meal-1', 'plus de riz', 'fr'));

    expect(calls).toEqual(['consume']);
  });

  it('keeps a spent quota whole, and asks the model nothing', async () => {
    consumeFails = true;

    expect(await failure((meals) => meals.correct(user, 'meal-1', 'plus de riz', 'fr'))).toBe(refused);
    expect(calls).toEqual([]);
  });

  it('shows the model the plate before spending an analysis', async () => {
    found = stored([line('a')], {
      photos: [{ id: 'photo-1', key: 'key-1', position: 0, takenAt: now }],
    });
    await run((meals) => meals.correct(user, 'meal-1', 'plus de riz', 'fr'));

    expect(calls).toEqual(['readPhoto', 'consume', 'replaceEstimation']);
  });
});

describe('lines', () => {
  it('refuses a meal or a line it cannot find', async () => {
    expect(await failure((meals) => meals.confirmItem(user, 'meal-1', 'x'))).toBeInstanceOf(ItemNotFound);

    found = undefined;
    expect(await failure((meals) => meals.get(user, 'meal-1'))).toBeInstanceOf(MealNotFound);
  });

  it('refuses an alternative the model never offered', async () => {
    expect(await failure((meals) => meals.swapItem(user, 'meal-1', 'a', 'Vin'))).toBeInstanceOf(
      AlternativeNotFound,
    );
  });

  it('learns from a swap, unless told not to', async () => {
    const alternatives = [{ name: 'Vin', kcal: 1, proteinG: 0, carbG: 0, fatG: 0, fiberG: 0, alcoholG: 1 }];
    found = stored([line('a', { alternatives }), line('b')]);

    await run((meals) => meals.swapItem(user, 'meal-1', 'a', 'Vin'));
    expect(calls).toEqual(['changeLine', 'noteCorrection']);

    calls = [];
    await run((meals) => meals.swapItem(user, 'meal-1', 'a', 'Vin', false));
    expect(calls).toEqual(['changeLine']);
  });

  it('cannot resize a line with no quantity', async () => {
    found = stored([line('a', { quantity: 0 })]);

    expect(await failure((meals) => meals.resize(user, 'meal-1', 'a', 10))).toBeInstanceOf(ItemNotMeasurable);
  });

  it('learns from more of a food, not from the same portion in other words', async () => {
    await run((meals) => meals.resize(user, 'meal-1', 'a', 150));
    expect(calls).toEqual(['changeLine', 'notePortionFix']);

    calls = [];
    await run((meals) => meals.resize(user, 'meal-1', 'a', 3, 'tranches'));
    expect(calls).toEqual(['changeLine']);
  });

  it('keeps at least one line', async () => {
    found = stored([line('a')]);

    expect(await failure((meals) => meals.removeItem(user, 'meal-1', 'a'))).toBeInstanceOf(LastItem);
  });

  it('says in words what it invented when it was unsure', async () => {
    found = stored([line('a', { confidence: 0.2 }), line('b')]);
    await run((meals) => meals.removeItem(user, 'meal-1', 'a'));

    expect(calls).toEqual(['removeLines', 'notePortionFix', 'noteCorrection']);
  });

  it('never splits off a whole meal', async () => {
    expect(await failure((meals) => meals.split(user, 'meal-1', ['a', 'b']))).toBeInstanceOf(WholeMeal);
    expect(await failure((meals) => meals.split(user, 'meal-1', ['x']))).toBeInstanceOf(ItemNotFound);
  });
});

describe('the plate', () => {
  it('has nothing to rescale without a reference', async () => {
    found = stored([line('a')], { scale: null });

    expect(await failure((meals) => meals.rescale(user, 'meal-1', 'smaller'))).toBeInstanceOf(NothingMeasured);
  });

  it('writes nothing when the answer does not change', async () => {
    await run((meals) => meals.rescale(user, 'meal-1', 'asIs'));
    await run((meals) => meals.setEatenShare(user, 'meal-1', 'all'));

    expect(calls).toEqual([]);
  });

  it('settles the assumed fat, or removes it and learns', async () => {
    found = stored([line('a'), line('oil', { hidden: true })]);

    await run((meals) => meals.confirmCooking(user, 'meal-1', true));
    expect(calls).toEqual(['settleHidden']);

    calls = [];
    await run((meals) => meals.confirmCooking(user, 'meal-1', false));
    expect(calls).toEqual(['removeLines', 'notePortionFix']);
  });

  it('never leaves a meal without lines over cooking', async () => {
    found = stored([line('oil', { hidden: true })]);

    expect(await failure((meals) => meals.confirmCooking(user, 'meal-1', false))).toBeInstanceOf(LastItem);
  });

  it('removes the rows before the pictures', async () => {
    found = stored([line('a')], { photos: [{ id: 'photo-1', key: 'key-1', position: 0, takenAt: now }] });
    await run((meals) => meals.remove(user, 'meal-1'));

    expect(calls).toEqual(['remove', 'removePhoto key-1']);
  });
});
