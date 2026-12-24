import { describe, expect, it } from 'bun:test';
import { BatchAnswer } from '@gloups/domain/Ai/BatchAnswer';
import { Estimation } from '@gloups/domain/Ai/Estimation';
import { MealIdeas, WeekAnswer } from '@gloups/domain/Ai/MealIdea';
import { TipAnswer } from '@gloups/domain/Ai/TipAnswer';
import { Array as Arr, Effect, Stream, String as Str } from 'effect';

import { jsonSystem } from '../../src/engine/ask.ts';
import { rounds } from '../../src/engine/rounds.ts';
import { cases } from '../golden/cases.ts';
import { goldenRequests, languagesOf } from '../golden/golden.ts';
import { limitsOf, saidIn } from '../golden/said.ts';
import { replyTo } from '../provider-stub.ts';
import { engine, sam, scoped } from './engine.ts';

/*
 * What each feature said to the engine is read back from the requests kept for
 * it, then said to this one. The prompts themselves are the features' to prove.
 */

describe('the requests of today, byte for byte', () => {
  for (const golden of cases) {
    for (const language of languagesOf(golden)) {
      const id = `${golden.name}.${language}` as const;
      it(id, () =>
        Effect.gen(function* () {
          const expected = yield* goldenRequests(id);
          const { bodies, layer } = yield* engine(Arr.map(golden.answers, replyTo));
          const said = yield* saidIn(expected);
          yield* rounds({
            ...said,
            ...limitsOf(golden),
            caller: { ...sam, language },
            effort: golden.purpose === 'photo' ? 'medium' : 'low',
            purpose: golden.purpose,
          }).pipe(Stream.runDrain, Effect.provide(layer));
          expect(bodies).toEqual([...expected]);
        }).pipe(scoped));
    }
  }
});

describe('the shape of an answer, as the prompt spells it', () => {
  it.each([
    ['text-bare', Estimation],
    ['correction-text', Estimation],
    ['tips-bare', TipAnswer],
    ['ideas-bare', MealIdeas],
    ['week-bare', WeekAnswer],
    ['batch-bare', BatchAnswer],
  ] as const)('%s', (name, answer) =>
    Effect.gen(function* () {
      const requests = yield* goldenRequests(`${name}.fr`);
      const { system } = yield* saidIn(requests);
      const [prompt] = Str.split(system, '\n\nRéponds uniquement avec un objet JSON');
      expect(jsonSystem({ answer, system: prompt })).toBe(system);
    }).pipe(Effect.runPromise),
  );
});
