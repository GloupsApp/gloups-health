import { beforeEach, describe, expect, it } from 'bun:test';
import type { DaySummary, MealIdea } from '@gloups/contracts';
import { Array as Arr, Effect, Layer } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import { IdeasNotWritten } from '../domain/errors';
import { CoachAllowance } from './coach-allowance';
import { CookingContext } from './cooking-context';
import { IdeaWriter } from './idea-writer';
import { Ideas, type IdeasEvent } from './ideas';

const user = UserId.make('user-1');
const idea = (title: string, totalKcal: number) => ({ title, totalKcal }) as MealIdea;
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

let remaining: number;
let streamed: MealIdea[];
let whole: MealIdea[] | null;
let broken: boolean;
let consumed: number;
let released: number;
let events: IdeasEvent[];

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
          kitchen: {} as never,
          skipped: [],
          timeZone: 'Europe/Paris',
          summaries: [summary(remaining)],
          recentTitles: [],
        })),
    }),
  ),
  Layer.succeed(
    IdeaWriter,
    IdeaWriter.of({
      write: (_, onIdea) =>
        broken
          ? Effect.die('model down')
          : Effect.forEach(streamed, onIdea, { concurrency: 1, discard: true }).pipe(
              Effect.andThen(Effect.sync(() => whole)),
            ),
    }),
  ),
);

const run = <A, E>(use: (ideas: Ideas['Service']) => Effect.Effect<A, E>) =>
  Effect.service(Ideas).pipe(
    Effect.flatMap(use),
    Effect.provide(Ideas.layer.pipe(Layer.provide(memory))),
  );

const emit = (event: IdeasEvent) =>
  Effect.sync(() => {
    events.push(event);
  });

const ask = (ideas: Ideas['Service']) => ideas.stream(user, 'dinner', '2030-09-10', 'fr', emit);
const titles = () => Arr.flatMap(events, (event) => (event.type === 'idea' ? [event.idea.title] : []));

beforeEach(() => {
  remaining = 2000;
  streamed = [];
  whole = [];
  consumed = 0;
  released = 0;
  broken = false;
  events = [];
});

describe('Ideas', () => {
  it('says the day is full without spending a question', () =>
    Effect.gen(function* () {
      remaining = 0;
      yield* run(ask);

      expect(events).toEqual([{ type: 'full' }]);
      expect(consumed).toBe(0);
    }).pipe(Effect.runPromise));

  it('hands over no more than three ideas', () =>
    Effect.gen(function* () {
      streamed = Arr.map(['a', 'b', 'c', 'd'], (title) => idea(title, 400));
      yield* run(ask);

      expect(titles()).toEqual(['a', 'b', 'c']);
    }).pipe(Effect.runPromise));

  it('leaves out an idea that does not fit', () =>
    Effect.gen(function* () {
      streamed = [idea('Trop', 1900), idea('Juste', 400)];
      yield* run(ask);

      expect(titles()).toEqual(['Juste']);
    }).pipe(Effect.runPromise));

  it('falls back on the whole answer when nothing came through the stream', () =>
    Effect.gen(function* () {
      whole = [idea('Soupe', 400), idea('Trop', 1900)];
      yield* run(ask);

      expect(titles()).toEqual(['Soupe']);
    }).pipe(Effect.runPromise));

  it('gives the question back when nothing can be read', () =>
    Effect.gen(function* () {
      whole = null;
      const error = yield* run((ideas) => Effect.flip(ask(ideas)));

      expect(error).toBeInstanceOf(IdeasNotWritten);
      expect(released).toBe(1);
    }).pipe(Effect.runPromise));

  it('gives the question back when the model breaks', () =>
    Effect.gen(function* () {
      broken = true;
      yield* run((ideas) => Effect.exit(ask(ideas)));

      expect(consumed).toBe(1);
      expect(released).toBe(1);
    }).pipe(Effect.runPromise));

  it('keeps what came through even if the whole answer cannot be read', () =>
    Effect.gen(function* () {
      streamed = [idea('Soupe', 400)];
      whole = null;
      yield* run(ask);

      expect(released).toBe(0);
      expect(events.at(-1)?.type).toBe('done');
    }).pipe(Effect.runPromise));
});
