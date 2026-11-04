/**
 * Scores the estimation prompt against the reference dataset.
 *
 * Every run spends real money, so it is never part of the CI suite:
 *   pnpm --filter @mioum/api eval
 *
 * The headline number is the mean absolute percentage error on calories. The
 * spec's exit criterion for batch two is under 20 percent.
 */
import { readFile } from 'node:fs/promises';
import { Console, Effect } from 'effect';
import { resolve } from 'node:path';
import { agentConfig } from '../src/config';
import { estimationSchema, totalsFromEstimation } from '@mioum/contracts';
import { ESTIMATION_SYSTEM_PROMPT, buildEstimationMessage } from '../src/analysis/prompt';
import { estimationJsonSchema } from '../src/analysis/schema';
import { AgentService } from '../src/ai/agent.service';
import { localMoment } from '../src/analysis/clock';

interface EvalCase {
  id: string;
  text: string;
  hour: number;
  kcal: number;
  proteinG: number;
  carbG: number;
  fatG: number;
}

const scoreCase = Effect.fnUntraced(function* (agent: AgentService, testCase: EvalCase) {
  const eatenAt = new Date(2026, 8, 10, testCase.hour, 0, 0);

  const answer = yield* agent.run<unknown>({
    system: ESTIMATION_SYSTEM_PROMPT,
    effort: 'low',
    text: buildEstimationMessage({
      text: testCase.text,
      eatenAtLabel: localMoment(eatenAt),
      recentCorrections: [],
      habits: '',
      portions: '',
    }),
    schema: estimationJsonSchema(),
  });

  const parsed = estimationSchema.safeParse(answer.parsed);
  if (!parsed.success) {
    return { id: testCase.id, failed: true as const };
  }

  const totals = totalsFromEstimation(parsed.data);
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
    model: answer.model,
  };
});

const main = Effect.gen(function* () {
  const dataset = yield* Effect.tryPromise(
    async () =>
      JSON.parse(await readFile(resolve(__dirname, 'dataset.json'), 'utf8')) as { cases: EvalCase[] },
  );
  const config = yield* agentConfig;
  const agent = yield* AgentService.make(config);
  const results = [];

  for (const testCase of dataset.cases) {
    const result = yield* scoreCase(agent, testCase);
    results.push(result);
    if (result.failed) {
      yield* Console.log(`${result.id.padEnd(20)} UNPARSEABLE`);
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
