import { UnexpectedFailure } from '../../shared/domain/refusals';
import { beforeEach, describe, expect, it } from 'bun:test';
import type { CoachPlate } from '@gloups/contracts';
import { Array as Arr, DateTime, Effect, Exit, Layer } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import type { CoachMeal } from '../domain/coach';
import { Coach, PlateNotFound } from './coach';
import { CoachMind, CoachQuestions, CoachThreads, CoachUpstream, type CoachMessage } from './coach-ports';

const user = UserId.make('user-1');
const noted: CoachMeal = { id: 'meal-1', title: 'Riz', totalKcal: 300, action: 'logged' };
const plate = { title: 'Ton dîner', items: [], totalKcal: 300, proteinG: 20 } as unknown as CoachPlate;
const message = (extra: Partial<CoachMessage> = {}): CoachMessage => ({
  id: 'message-1',
  role: 'assistant',
  content: 'Voilà',
  createdAt: DateTime.toDate(DateTime.nowUnsafe()),
  meals: [],
  plate: null,
  ...extra,
});

let limit: number | null;
let turn: 'ok' | 'fails' | 'dies';
let stored: CoachMessage | undefined;
let recent: CoachMessage[];
let kept: string[];
let calls: string[];

const note = (name: string) =>
  Effect.sync(() => {
    calls.push(name);
  });

const memory = Layer.mergeAll(
  Layer.succeed(
    CoachThreads,
    CoachThreads.of({
      clear: () => note('clear'),
      lever: () => Effect.succeed(null),
      recent: () => Effect.sync(() => recent),
      stillLogged: () => Effect.sync(() => kept),
      answer: () => Effect.sync(() => stored),
      notePlate: () => note('notePlate'),
      saveTurn: () => note('saveTurn').pipe(Effect.as('answer-1')),
    }),
  ),
  Layer.succeed(
    CoachMind,
    CoachMind.of({
      converse: () => {
        if (turn === 'fails') return Effect.fail(CoachUpstream.make({ cause: UnexpectedFailure.make({ cause: 'model' }) }));
        if (turn === 'dies') return Effect.die('database');
        return note('converse').pipe(Effect.as({ text: 'Oui', meals: [], lever: null, plate: null }));
      },
      logPlate: (_user, _plate, _language, requestId) => note(`logPlate ${requestId}`).pipe(Effect.as(noted)),
    }),
  ),
  Layer.succeed(
    CoachQuestions,
    CoachQuestions.of({
      consume: () => note('consume').pipe(Effect.andThen(Effect.sync(() => ({ used: 1, limit, remaining: limit })))),
      release: () => note('release'),
    }),
  ),
);

const provided = <A, E>(use: (coach: Coach['Service']) => Effect.Effect<A, E>) =>
  Effect.service(Coach).pipe(Effect.flatMap(use), Effect.provide(Coach.layer.pipe(Layer.provide(memory))));

const ask = (coach: Coach['Service']) => coach.ask(user, 'Que manger ?', 'fr', () => Effect.void);

beforeEach(() => {
  limit = 3;
  turn = 'ok';
  stored = message();
  recent = [];
  kept = [];
  calls = [];
});

describe('Coach.ask', () => {
  it('spends a question, answers, then keeps the turn', () =>
    Effect.gen(function* () {
      const reply = yield* provided(ask);

      expect(reply).toMatchObject({ text: 'Oui', messageId: 'answer-1' });
      expect(calls).toEqual(['consume', 'converse', 'saveTurn']);
    }).pipe(Effect.runPromise));

  it('gives the question back when the turn fails, and keeps nothing', () =>
    Effect.gen(function* () {
      turn = 'fails';
      yield* Effect.exit(provided(ask));

      expect(calls).toEqual(['consume', 'release']);
    }).pipe(Effect.runPromise));

  it('gives the question back on a defect too', () =>
    Effect.gen(function* () {
      turn = 'dies';
      const exit = yield* Effect.exit(provided(ask));

      expect(Exit.isFailure(exit)).toBe(true);
      expect(calls).toEqual(['consume', 'release']);
    }).pipe(Effect.runPromise));

  it('gives nothing back to someone without a limit', () =>
    Effect.gen(function* () {
      limit = null;
      turn = 'fails';
      yield* Effect.exit(provided(ask));

      expect(calls).toEqual(['consume']);
    }).pipe(Effect.runPromise));
});

describe('Coach.history', () => {
  it('reads oldest first', () =>
    Effect.gen(function* () {
      recent = [message({ id: 'new' }), message({ id: 'old' })];
      const thread = yield* provided((coach) => coach.history(user));

      expect(Arr.map(thread, ({ id }) => id)).toEqual(['old', 'new']);
    }).pipe(Effect.runPromise));

  it('marks an addition taken back since', () =>
    Effect.gen(function* () {
      recent = [message({ meals: [noted, { ...noted, id: 'meal-2' }] })];
      kept = ['meal-2'];
      const [first] = yield* provided((coach) => coach.history(user));

      expect(first === undefined ? undefined : Arr.map(first.meals, ({ undone }) => undone)).toEqual([
        true,
        undefined,
      ]);
    }).pipe(Effect.runPromise));
});

describe('Coach.notePlate', () => {
  it('refuses an answer without a plate', () =>
    Effect.gen(function* () {
      const error = yield* provided((coach) => Effect.flip(coach.notePlate(user, 'message-1', 'fr')));

      expect(error).toBeInstanceOf(PlateNotFound);
    }).pipe(Effect.runPromise));

  it('notes the plate once', () =>
    Effect.gen(function* () {
      stored = message({ plate });
      const first = yield* provided((coach) => coach.notePlate(user, 'message-1', 'fr'));
      expect(first).toEqual(noted);
      expect(calls).toEqual(['logPlate coach-plate:message-1', 'notePlate']);

      calls = [];
      stored = message({ plate: { ...plate, mealId: 'meal-1' }, meals: [noted] });
      kept = ['meal-1'];
      const again = yield* provided((coach) => coach.notePlate(user, 'message-1', 'fr'));
      expect(again).toEqual(noted);
      expect(calls).toEqual([]);
    }).pipe(Effect.runPromise));

  it('notes it again when the meal it made was deleted', () =>
    Effect.gen(function* () {
      stored = message({ plate: { ...plate, mealId: 'meal-1' }, meals: [noted] });
      yield* provided((coach) => coach.notePlate(user, 'message-1', 'fr'));

      expect(calls).toEqual(['logPlate coach-plate:message-1', 'notePlate']);
    }).pipe(Effect.runPromise));
});
