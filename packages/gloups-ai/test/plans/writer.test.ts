import { describe, expect, it } from 'bun:test';
import { type BatchBrief, type IdeasBrief, PlanWriter } from '@gloups/domain/Ai/PlanWriter';
import { DEFAULT_KITCHEN } from '@gloups/domain/rules/kitchen';
import { Array as Arr, Effect, Layer, Stream } from 'effect';

import { PlanWriterLive } from '../../src/plans/writer.ts';
import { engine, HAIKU, sam, scoped } from '../engine/engine.ts';
import { json, type Reply, says } from '../provider-stub.ts';

const target = { remainingKcal: 900, kcal: 500, proteinG: 30, carbG: 50, fatG: 15, fiberG: 8 };
const ideasBrief: IdeasBrief = {
  ...sam,
  date: '2026-11-19',
  kitchen: DEFAULT_KITCHEN,
  mealType: 'dinner',
  recentTitles: [],
  target,
};
const batchBrief: BatchBrief = {
  ...sam,
  cookDate: '2026-11-22',
  inBox: false,
  kitchen: DEFAULT_KITCHEN,
  minutes: 60,
  moments: [
    {
      mealType: 'lunch',
      boxes: 2,
      fridgeBoxes: 2,
      dishes: 1,
      kcalPerBox: 500,
      proteinPerBox: 30,
      carbPerBox: 50,
      fatPerBox: 15,
      fiberPerBox: 8,
    },
  ],
  people: 1,
  recentTitles: [],
};
const chili = {
  title: 'Chili',
  why: 'Fondant.',
  mealType: 'lunch',
  portions: 2,
  totalKcal: 500,
  proteinG: 30,
  carbG: 50,
  fatG: 15,
  fiberG: 12,
  appliances: ['hob'],
  freezes: true,
  reheat: '3 min au micro-ondes',
  finish: null,
} as const;
const session = { recipes: [chili], steps: [], shopping: [] };
const empty = { ...session, recipes: [] };

const writing = Effect.fnUntraced(function* <A, E>(
  replies: readonly Reply[],
  use: (writer: PlanWriter['Service']) => Effect.Effect<A, E>,
) {
  const { bodies, layer } = yield* engine(replies);
  const result = yield* PlanWriter.pipe(Effect.flatMap(use), Effect.provide(Layer.provide(PlanWriterLive, layer)));
  return { bodies, result };
});

describe('a batch without a dish', () => {
  it('is asked for again', () =>
    Effect.gen(function* () {
      const { result } = yield* writing([says(json(empty)), says(json(session))], (writer) =>
        writer.batch(batchBrief).pipe(Stream.runCollect),
      );
      expect<unknown>(result).toEqual([
        { _tag: 'Restarted' },
        { _tag: 'Part', part: chili },
        { _tag: 'Done', model: HAIKU, value: session },
      ]);
    }).pipe(scoped));

  it('is unreadable the second time', () =>
    Effect.gen(function* () {
      const { result } = yield* writing([says(json(empty)), says(json(empty))], (writer) =>
        writer.batch(batchBrief).pipe(Stream.runDrain, Effect.flip),
      );
      expect(result.code).toBe('ai_unreadable');
    }).pipe(scoped));
});

describe('the direction drawn for a plan', () => {
  const askedWith = Effect.fnUntraced(function* (...[novelty]: [novelty: boolean]) {
    const { bodies } = yield* writing([says('{"ideas":[]}')], (writer) =>
      writer.ideas({ ...ideasBrief, kitchen: { ...DEFAULT_KITCHEN, novelty } }).pipe(Stream.runDrain),
    );
    return Arr.join(bodies, '\n');
  });

  it('is for who likes to discover', () =>
    Effect.gen(function* () {
      const curious = yield* askedWith(true);
      const settled = yield* askedWith(false);
      expect(curious).toContain('Piste pour cette fois: ');
      expect(settled).not.toContain('Piste pour cette fois: ');
    }).pipe(scoped));
});
