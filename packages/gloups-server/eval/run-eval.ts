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
import { readFile } from 'node:fs/promises';
import { Console, Effect, Result } from 'effect';
import { resolve } from 'node:path';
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
  const eatenAt = dateAt(`2026-09-10T${String(testCase.hour).padStart(2, '0')}:00:00+02:00`);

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
    expected === 0 ? 0 : Math.abs(actual - expected) / expected;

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
  const dataset = (yield* Effect.promise(() => readFile(resolve(__dirname, 'dataset.json'), 'utf8')).pipe(
    Effect.flatMap(fromJson),
  )) as { cases: EvalCase[] };
  const agent = makeClaudeAgent(yield* modelConfig);
  const results = [];

  for (const testCase of dataset.cases) {
    const result = yield* scoreCase(agent, testCase);
    results.push(result);
    if (result.failed) {
      yield* Console.log(`${result.id.padEnd(20)} FAILED ${result.reason}`);
      continue;
    }
    yield* Console.log(
      `${result.id.padEnd(20)} ${String(result.predictedKcal).padStart(5)} vs ${String(
        result.expectedKcal,
      ).padStart(5)}  ${(result.kcalError * 100).toFixed(1).padStart(5)}%`,
    );
  }

  const scored = results.filter((result) => !result.failed);
  const mean = (pick: (r: (typeof scored)[number]) => number) =>
    scored.reduce((total, r) => total + pick(r), 0) / scored.length;

  yield* Console.log('\n--- summary ---');
  yield* Console.log(`cases scored     ${scored.length}/${results.length}`);
  yield* Console.log(`kcal MAPE        ${(mean((r) => r.kcalError) * 100).toFixed(1)}%`);
  yield* Console.log(`protein MAPE     ${(mean((r) => r.proteinError) * 100).toFixed(1)}%`);
  yield* Console.log(`carb MAPE        ${(mean((r) => r.carbError) * 100).toFixed(1)}%`);
  yield* Console.log(`fat MAPE         ${(mean((r) => r.fatError) * 100).toFixed(1)}%`);
  yield* Console.log(`model            ${scored[0]?.model ?? 'none'}`);
});

await Effect.runPromise(Effect.scoped(main));
