import { HouseFull, UnexpectedFailure } from '../../shared/domain/refusals';
import { beforeEach, describe, expect, it } from 'bun:test';
import type { Estimation, EstimationItem, Meal } from '@gloups/contracts';
import { DateTime, Effect, Layer } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import { MealUpstream, NotFood } from '../domain/errors';
import { Analysis, type AnalysisItem } from './analysis';
import {
  EstimatedMeals,
  EstimationCache,
  EstimationWriter,
  PersonalContexts,
  type EstimateRecord,
} from './estimations';
import { MealAllowance } from './meal-neighbours';
import { MealRecords } from './meal-records';

const userId = UserId.make('user-1');
const meal = { id: 'meal-1' } as Meal;
const item = { name: 'Riz' } as EstimationItem;
const answer = (notFood = false): EstimateRecord => ({
  estimation: { notFood, items: [item] } as Estimation,
  model: 'model',
});
const text = {
  userId,
  text: 'du riz',
  eatenAt: DateTime.toDateUtc(DateTime.nowUnsafe()),
  source: 'text' as const,
  language: 'fr' as const,
};
const photo = {
  userId,
  image: Buffer.from('x'),
  mediaType: 'image/jpeg' as const,
  eatenAt: DateTime.toDateUtc(DateTime.nowUnsafe()),
  language: 'fr' as const,
};

let cached: EstimateRecord | null;
let logged: Meal | null;
let written: EstimateRecord;
let writerFails: boolean;
let replayed: boolean;
let saveFails: boolean;
let refusal: MealUpstream | null;
let limit: number | null;
let calls: string[];
let items: AnalysisItem[];

const note = (name: string) =>
  Effect.sync(() => {
    calls.push(name);
  });

const unused = () => Effect.die('unused');

const save = Effect.suspend(() =>
  saveFails ? Effect.die('database down') : note('save').pipe(Effect.as({ meal, replayed })),
);

const memory = Layer.mergeAll(
  Layer.succeed(
    MealAllowance,
    MealAllowance.of({
      peek: () => note('peek').pipe(Effect.as({ used: 1, limit: 3, remaining: 2 })),
      consume: () =>
        refusal === null
          ? note('consume').pipe(Effect.andThen(Effect.sync(() => ({ used: 1, limit, remaining: limit }))))
          : Effect.fail(refusal),
      release: () => note('release'),
    }),
  ),
  Layer.succeed(
    EstimationCache,
    EstimationCache.of({
      textKey: () => Effect.succeed('key'),
      photoKey: () => Effect.succeed('key'),
      read: () => Effect.sync(() => cached),
      write: () => note('cache'),
    }),
  ),
  Layer.succeed(PersonalContexts, PersonalContexts.of({
    read: () => Effect.succeed({ corrections: [], habits: '', portions: '', timeZone: 'Europe/Paris' }),
  })),
  Layer.succeed(
    EstimationWriter,
    EstimationWriter.of({
      text: () =>
        writerFails
          ? Effect.fail(MealUpstream.make({ cause: UnexpectedFailure.make({ cause: 'model' }) }))
          : note('model').pipe(Effect.andThen(Effect.sync(() => written))),
      photo: (_, __, onItem) =>
        writerFails
          ? Effect.fail(MealUpstream.make({ cause: UnexpectedFailure.make({ cause: 'model' }) }))
          : note('model').pipe(
              Effect.andThen(onItem(item)),
              Effect.andThen(Effect.sync(() => written)),
            ),
    }),
  ),
  Layer.succeed(
    EstimatedMeals,
    EstimatedMeals.of({
      saveText: () => save,
      savePhoto: () => save,
    }),
  ),
  Layer.succeed(
    MealRecords,
    MealRecords.of({
      alreadyLogged: () => Effect.sync(() => logged),
      timeZone: unused,
      recent: unused,
      find: unused,
      photoKey: unused,
      remove: unused,
      place: unused,
      insert: unused,
      update: unused,
      changeLine: unused,
      addLines: unused,
      removeLines: unused,
      settleHidden: unused,
      split: unused,
      rewrite: unused,
      replaceEstimation: unused,
      noteCorrection: unused,
      notePortionFix: unused,
    }),
  ),
);

const run = <A, E>(use: (analysis: Analysis['Service']) => Effect.Effect<A, E>) =>
  Effect.service(Analysis).pipe(Effect.flatMap(use), Effect.provide(Analysis.layer.pipe(Layer.provide(memory))));

const emit = (event: AnalysisItem) =>
  Effect.sync(() => {
    items.push(event);
  });

beforeEach(() => {
  cached = null;
  logged = null;
  written = answer();
  writerFails = false;
  replayed = false;
  saveFails = false;
  refusal = null;
  limit = 3;
  calls = [];
  items = [];
});

describe('Analysis.analyseText', () => {
  it('spends an analysis, keeps the answer, and saves the meal', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const result = yield* run((analysis) => analysis.analyseText(text));

        expect(result.cached).toBe(false);
        expect(calls).toEqual(['consume', 'model', 'cache', 'save']);
      }),
    ));

  it('spends nothing on an answer already paid for', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        cached = answer();
        const result = yield* run((analysis) => analysis.analyseText(text));

        expect(result.cached).toBe(true);
        expect(calls).toEqual(['save', 'peek']);
      }),
    ));

  it('gives the analysis back when the sentence names no food, and keeps nothing', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        written = answer(true);
        const error = yield* run((analysis) => Effect.flip(analysis.analyseText(text)));

        expect(error).toBeInstanceOf(NotFood);
        expect(calls).toEqual(['consume', 'model', 'release']);
      }),
    ));

  it('gives the analysis back when the model fails', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        writerFails = true;
        yield* run((analysis) => Effect.flip(analysis.analyseText(text)));

        expect(calls).toEqual(['consume', 'release']);
      }),
    ));

  it('gives the analysis back when a twin send saved the meal first', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        replayed = true;
        const result = yield* run((analysis) => analysis.analyseText(text));

        expect(result.cached).toBe(true);
        expect(calls).toEqual(['consume', 'model', 'cache', 'save', 'release', 'peek']);
      }),
    ));

  it('gives the analysis back when the meal cannot be saved', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        saveFails = true;
        yield* run((analysis) => Effect.exit(analysis.analyseText(text)));

        expect(calls).toEqual(['consume', 'model', 'cache', 'release']);
      }),
    ));

  it('gives nothing back to someone without a limit', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        limit = null;
        writerFails = true;
        yield* run((analysis) => Effect.flip(analysis.analyseText(text)));

        expect(calls).toEqual(['consume']);
      }),
    ));
});

describe('Analysis.analysePhoto', () => {
  it('answers a replay with the meal it already made, at no cost', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        logged = meal;
        const result = yield* run((analysis) => analysis.analysePhoto(photo, emit));

        expect(result).toMatchObject({ type: 'done', cached: true });
        expect(calls).toEqual(['peek']);
      }),
    ));

  it('replays the items of a cached photo', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        cached = answer();
        const result = yield* run((analysis) => analysis.analysePhoto(photo, emit));

        expect(result).toMatchObject({ type: 'done', cached: true });
        expect(items).toEqual([{ type: 'item', item }]);
        expect(calls).toEqual(['save', 'peek']);
      }),
    ));

  it('asks the model again rather than serve a cached non-food', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        cached = answer(true);
        yield* run((analysis) => analysis.analysePhoto(photo, emit));

        expect(calls).toContain('model');
      }),
    ));

  it('hands over each food as it is written', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const result = yield* run((analysis) => analysis.analysePhoto(photo, emit));

        expect(result).toMatchObject({ type: 'done', cached: false });
        expect(items).toEqual([{ type: 'item', item }]);
      }),
    ));

  it('reads a spent quota as exhausted, and the shared ceiling as a busy server', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        refusal = MealUpstream.make({ cause: UnexpectedFailure.make({ cause: 'spent' }) });
        const spent = yield* run((analysis) => analysis.analysePhoto(photo, emit));
        expect(spent).toEqual({
          type: 'error',
          code: 'quota_exhausted',
        });

        refusal = MealUpstream.make({
          cause: HouseFull.make({ resetsAt: DateTime.toDateUtc(DateTime.makeUnsafe(0)) }),
        });
        const full = yield* run((analysis) => analysis.analysePhoto(photo, emit));
        expect(full).toEqual({
          type: 'error',
          code: 'unavailable',
        });
        expect(calls).toEqual([]);
      }),
    ));

  it('gives the analysis back when the model fails, as a result rather than an error', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        writerFails = true;
        const result = yield* run((analysis) => analysis.analysePhoto(photo, emit));

        expect(result).toEqual({ type: 'error', code: 'analysis_failed' });
        expect(calls).toEqual(['consume', 'release']);
      }),
    ));

  it('charges one analysis for a plate a twin send saved first', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        replayed = true;
        const result = yield* run((analysis) => analysis.analysePhoto(photo, emit));

        expect(result).toMatchObject({ type: 'done', cached: true });
        expect(calls).toEqual(['consume', 'model', 'cache', 'save', 'release', 'peek']);
      }),
    ));

  it('gives the analysis back when the plate cannot be saved', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        saveFails = true;
        yield* run((analysis) => Effect.exit(analysis.analysePhoto(photo, emit)));

        expect(calls).toEqual(['consume', 'model', 'cache', 'release']);
      }),
    ));

  it('gives the analysis back for a plate with no food', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        written = answer(true);
        const result = yield* run((analysis) => analysis.analysePhoto(photo, emit));

        expect(result).toEqual({ type: 'error', code: 'no_food' });
        expect(calls).toEqual(['consume', 'model', 'release']);
      }),
    ));
});
