/**
 * Scores the estimation prompt against the reference dataset, on the same path
 * a typed meal takes in production, minus the person's own habits and corrections.
 *
 * Every run spends real money, so it is never part of the CI suite:
 *   bun run --filter @gloups/server eval
 *
 * The headline number is the mean absolute percentage error on calories. The
 * spec's exit criterion for batch two is under 20 percent.
 */
import { BunServices } from '@effect/platform-bun';
import { Array as Arr, Console, Effect, FileSystem, Number as Num, Option, Path, Result, String as Str } from 'effect';
import { modelConfig } from '../src/config';
import { estimationSchema, totalsFromEstimation, safeParse } from '@gloups/contracts';
import { ESTIMATION_SYSTEM_PROMPT, buildEstimationMessage } from '../src/logging/infrastructure/analysis/prompt';
import { CIQUAL_TOOL, ground } from '../src/logging/infrastructure/analysis/ciqual';
import { estimationJsonSchema } from '../src/logging/infrastructure/analysis/schema';
import type { Agent } from '../src/ai/agent';
import { makeClaudeAgent } from '../src/ai/claude-agent';
import { localMoment } from '../src/logging/infrastructure/analysis/clock';
import { dateAt } from '../src/shared/domain/wall-clock';
import { fromJson } from '../src/shared/domain/json';

interface EvalCase {
  id: string;
  text: string;
  hour: number;
  kcal: number;
  proteinG: number;
  carbG: number;
  fatG: number;
}

const scoreCase = Effect.fnUntraced(function* (agent: Agent['Service'], testCase: EvalCase) {
  // Paris is two hours ahead of UTC in September.
  const eatenAt = dateAt(`2026-09-10T${Str.padStart(String(testCase.hour), 2, '0')}:00:00+02:00`);

  const asked = agent.run<unknown>({
    system: ESTIMATION_SYSTEM_PROMPT,
    effort: 'low',
    language: 'fr',
    text: buildEstimationMessage({
      text: testCase.text,
      eatenAtLabel: localMoment(eatenAt, 'Europe/Paris'),
      recentCorrections: [],
      habits: '',
      portions: '',
    }),
    schema: estimationJsonSchema(),
    tools: [CIQUAL_TOOL],
  });
  // A refused call counts against the model, and the rest of the set still runs.
  const answer = yield* Effect.result(asked);
  if (Result.isFailure(answer)) {
    return { id: testCase.id, failed: true as const, reason: 'provider error' };
  }

  if (answer.success.parsed === null) return { id: testCase.id, failed: true as const, reason: 'no json' };
  const parsed = safeParse(estimationSchema, answer.success.parsed);
  if (!parsed.success) {
    return { id: testCase.id, failed: true as const, reason: `schema ${parsed.error.message}` };
  }

  const totals = totalsFromEstimation(ground(parsed.data));
  const error = (actual: number, expected: number) =>
    Option.getOrElse(Num.divide(Math.abs(actual - expected), expected), () => 0);

  return {
    id: testCase.id,
    failed: false as const,
    predictedKcal: totals.totalKcal,
    expectedKcal: testCase.kcal,
    kcalError: error(totals.totalKcal, testCase.kcal),
    proteinError: error(totals.proteinG, testCase.proteinG),
    carbError: error(totals.carbG, testCase.carbG),
    fatError: error(totals.fatG, testCase.fatG),
    model: answer.success.model,
  };
});

const main = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dataset = (yield* fs.readFileString(path.resolve(__dirname, 'dataset.json')).pipe(
    Effect.flatMap(fromJson),
  )) as { cases: EvalCase[] };
  const config = yield* modelConfig;
  const agent = makeClaudeAgent(config);
  const results = [];

  for (const testCase of dataset.cases) {
    const result = yield* scoreCase(agent, testCase);
    results.push(result);
    if (result.failed) {
      yield* Console.log(`${Str.padEnd(result.id, 20)} FAILED ${result.reason}`);
      continue;
    }
    yield* Console.log(
      `${Str.padEnd(result.id, 20)} ${Str.padStart(String(result.predictedKcal), 5)} vs ${Str.padStart(
        String(result.expectedKcal),
        5,
      )}  ${Str.padStart((result.kcalError * 100).toFixed(1), 5)}%`,
    );
  }

  const scored = Arr.filter(results, (result) => !result.failed);
  const mean = (pick: (r: (typeof scored)[number]) => number) =>
    Arr.reduce(scored, 0, (total, r) => total + pick(r)) / scored.length;

  yield* Console.log('\n--- summary ---');
  yield* Console.log(`cases scored     ${scored.length}/${results.length}`);
  yield* Console.log(`kcal MAPE        ${(mean((r) => r.kcalError) * 100).toFixed(1)}%`);
  yield* Console.log(`protein MAPE     ${(mean((r) => r.proteinError) * 100).toFixed(1)}%`);
  yield* Console.log(`carb MAPE        ${(mean((r) => r.carbError) * 100).toFixed(1)}%`);
  yield* Console.log(`fat MAPE         ${(mean((r) => r.fatError) * 100).toFixed(1)}%`);
  yield* Console.log(`model            ${scored[0]?.model ?? 'none'}`);
});

await main.pipe(Effect.scoped, Effect.provide(BunServices.layer), Effect.runPromise);
