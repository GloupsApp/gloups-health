import { describe, expect, it } from 'bun:test';
import { type TipBrief, TipWriter } from '@gloups/domain/Ai/TipWriter';
import { DaySummary } from '@gloups/domain/rules/day';
import type { Food } from '@gloups/domain/rules/meal';
import { Array as Arr, Effect, Layer, Schema, String as Str } from 'effect';

import { tipsMessage } from '../../src/tips/prompt.ts';
import { TipWriterLive } from '../../src/tips/writer.ts';
import { engine, sam, scoped } from '../engine/engine.ts';
import { cases } from '../golden/cases.ts';
import { type GoldenCase, goldenRequests, languagesOf, type TipsInput } from '../golden/golden.ts';
import { json, type Reply, replyTo, says } from '../provider-stub.ts';

const isTips = (golden: GoldenCase): golden is Extract<GoldenCase, { readonly call: 'tips' }> => golden.call === 'tips';
const tips = Arr.filter(cases, isTips);

/** What a day holds since, and tips say nothing of. */
const unsaid = {
  activeDoneKcal: 0,
  restingKcal: 0,
  movingKcal: 0,
  usualMovingKcal: 0,
  usualSource: 'profile',
  untilRaiseKcal: 0,
  recentActivity: [],
  deltaKcal: 0,
  adjustKcal: 0,
  adjustment: null,
  hunger: null,
  asksHunger: false,
  meals: [],
  planned: [],
};

const foodOf = ({ alternatives, hidden, name, quantity, unit, kcal, proteinG }: TipsInput['lines'][number]): Food => ({
  name,
  hidden,
  confidence: 1,
  alternatives,
  portion: { quantity, unit, grams: null, kcal, proteinG, carbG: 0, fatG: 0, fiberG: 0, alcoholG: 0 },
});

const briefOf = Effect.fnUntraced(function* ({ day, lines, meal }: TipsInput) {
  const brief: TipBrief = {
    ...sam,
    day: yield* Schema.decodeUnknownEffect(DaySummary)({ ...day, ...unsaid }),
    goal: meal.goal,
    lines: Arr.map(lines, foodOf),
    title: meal.title,
    totalKcal: meal.totalKcal,
  };
  return brief;
}, Effect.orDie);

const proposing = Effect.fnUntraced(function* (replies: readonly Reply[], ...[brief]: [brief: TipBrief]) {
  const { bodies, layer, spent } = yield* engine(replies);
  const proposed = yield* TipWriter.pipe(
    Effect.flatMap((writer) => writer.write(brief)),
    Effect.provide(Layer.provide(TipWriterLive, layer)),
  );
  return { bodies, proposed, spent };
});

describe('tips', () => {
  for (const golden of tips) {
    for (const language of languagesOf(golden)) {
      const id = `${golden.name}.${language}` as const;
      it(`${id} are asked for with the bytes of today`, () =>
        Effect.gen(function* () {
          const expected = yield* goldenRequests(id);
          const brief = yield* briefOf(golden.input);
          const { bodies, spent } = yield* proposing(Arr.map(golden.answers, replyTo), { ...brief, language });
          expect(bodies).toEqual([...expected]);
          expect(spent).toMatchObject([{ person: sam.person, purpose: 'tips' }]);
        }).pipe(Effect.orDie, scoped));
    }
  }

  it.each([
    ['lose', 'Objectif: perdre du poids'],
    ['maintain', 'Objectif: maintenir son poids'],
    ['gain', 'Objectif: prendre du muscle'],
  ] as const)('are asked for someone who wants to %s in the words of today', (goal, expected) =>
    Effect.gen(function* () {
      const brief = yield* briefOf(tips[0]!.input);
      const [first] = Str.split('\n')(tipsMessage({ ...brief, goal }));
      expect(first).toBe(expected);
    }).pipe(scoped));

  const tip = { text: 'Une seule cuillère suffit.', kind: 'resize', line: 1, quantity: 1, name: '' } as const;

  it.each([
    ['what the model proposes', [says(json({ tips: [tip] }))], [tip], 1],
    ['nothing when the provider refuses', [{ status: 529 }], [], 1],
    ['nothing when no answer can be read', [says('non'), says(json({ tips: [{ ...tip, line: 0 }] }))], [], 2],
  ] as const)('are %s', (_, replies, expected, requests) =>
    Effect.gen(function* () {
      const [golden] = tips;
      if (golden === undefined) return yield* Effect.die('No golden tips');
      const brief = yield* briefOf(golden.input);
      const { bodies, proposed } = yield* proposing(replies, brief);
      expect(proposed).toEqual([...expected]);
      expect(bodies).toHaveLength(requests);
    }).pipe(scoped),
  );
});
