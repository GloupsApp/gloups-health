import { describe, expect, it } from 'bun:test';
import { BunServices } from '@effect/platform-bun';
import type { Estimation } from '@gloups/domain/Ai/Estimation';
import { AiFailure } from '@gloups/domain/Ai/Failure';
import { Array as Arr, ConfigProvider, Effect, Fiber, String as Str } from 'effect';
import { Command } from 'effect/cli';
import { TestClock, TestConsole } from 'effect/testing';

import dataset from '../../eval/dataset.json';
import { evalCommand } from '../../eval/run-eval.ts';
import { reasonOf, scoreOf, Spent, usage, verdict } from '../../eval/score.ts';
import { scoped } from '../engine/engine.ts';

const none = { ciqualCode: null, hidden: false, fiberG: 0, alcoholG: 0, alternatives: [], confidence: 1 };
const plate: Estimation = {
  title: 'Riz',
  mealType: 'lunch',
  items: [
    { ...none, name: 'Riz', quantity: 1, unit: 'bol', grams: 200, kcal: 300, proteinG: 6, carbG: 65, fatG: 1 },
    { ...none, name: 'Œuf', quantity: 1, unit: 'pièce', grams: 50, kcal: 75, proteinG: 6, carbG: 0, fatG: 5 },
  ],
  uncertainty: 0.1,
  notFood: false,
  scale: '',
};

describe('an estimate', () => {
  it('is scored on its lines, each figure against its own', () => {
    const score = scoreOf(plate, { kcal: 500, proteinG: 10, carbG: 65, fatG: 0 });
    expect(score).toEqual({ predictedKcal: 375, kcalError: 0.25, proteinError: 0.2, carbError: 0, fatError: 0 });
    const truth = { kcal: 499.6, proteinG: 10, carbG: 65, fatG: 0 };
    expect(verdict({ id: 'riz', score, truth })).toBe(`${Str.padEnd('riz', 20)}   375 vs   500   25.0%`);
  });

  it('that never came counts as failed, but not for want of a key', () =>
    Effect.gen(function* () {
      const busy = yield* reasonOf(AiFailure.make({ code: 'ai_overloaded' }));
      expect(busy).toBe('ai_overloaded');
      const { _tag } = yield* AiFailure.make({ code: 'ai_credential_invalid' }).pipe(reasonOf, Effect.flip);
      expect(_tag).toBe('NoKey');
    }).pipe(scoped));
});

describe('what a run used', () => {
  it('is read off the ledger, a meal at a time', () =>
    Effect.gen(function* () {
      const call = { person: null, purpose: 'text', model: 'claude-haiku-5-5', durationMs: 900 } as const;
      yield* usage(2).pipe(
        Effect.provideService(Spent, [
          { ...call, inputTokens: 3000, cacheWriteTokens: 2000, cachedTokens: 0, outputTokens: 400, costUsd: 0.001 },
          { ...call, inputTokens: 3000, cacheWriteTokens: 0, cachedTokens: 2000, outputTokens: 500, costUsd: 0.0005 },
          { ...call, inputTokens: 1000, cacheWriteTokens: 0, cachedTokens: 1000, outputTokens: 100, costUsd: 0.0001 },
        ]),
      );
      const printed = yield* TestConsole.logLines;
      expect(printed).toEqual([
        'tokens a meal    input 3500 (cache write 1000, cache read 1500), output 500',
        'calls a meal     1.5',
        'cost             $0.0016',
        'model            claude-haiku-5-5',
      ]);
    }).pipe(Effect.provide(TestConsole.layer), scoped));
});

describe('the evaluation of typed meals', () => {
  /** What it prints, run as from a terminal. */
  const run = Effect.fnUntraced(function* (...args: string[]) {
    const running = yield* Command.runWith(evalCommand, { version: 'test' })(args).pipe(
      Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env: {} })),
      Effect.exit,
      Effect.forkScoped,
    );
    yield* TestClock.adjust('1 minute');
    const exit = yield* Fiber.join(running);
    const printed = yield* TestConsole.logLines;
    return { exit, printed: Arr.map(printed, String) };
  });
  type Ran = ReturnType<typeof run>;
  const check = (name: string, test: Effect.Effect<void, Effect.Error<Ran>, Effect.Services<Ran>>) =>
    it(name, () =>
      test.pipe(Effect.provide([BunServices.layer, TestClock.layer(), TestConsole.layer]), Effect.orDie, scoped),
    );

  check('scores every meal on the script, for free',
    Effect.gen(function* () {
      const { exit, printed } = yield* run('--scripted');
      expect(exit._tag).toBe('Success');
      for (const { id } of dataset.cases) expect(printed).toContainEqual(expect.stringMatching(new RegExp(`^${id} .*%$`)));
      expect(printed).toContain(`cases scored     ${dataset.cases.length}/${dataset.cases.length}`);
      expect(printed).toContain('cost             $0.0000');
    }),
  );

  check('stops at once without a key',
    Effect.gen(function* () {
      const { exit, printed } = yield* run();
      expect(exit._tag).toBe('Failure');
      expect(printed).toEqual([]);
    }),
  );
});
