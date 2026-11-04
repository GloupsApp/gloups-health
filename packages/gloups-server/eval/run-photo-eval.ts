/**
 * Scores the photo analysis against weighed dishes, on the same path a scan
 * takes in production, minus the person's own habits and corrections.
 *
 * Every run spends real money, so it is never part of the CI suite:
 *   pnpm --filter @mioum/api eval:photos     (once, fetches the photos)
 *   pnpm --filter @mioum/api eval:photo [runs]
 *
 * Nutrition5k is a US cafeteria shot from above: the absolute error says little
 * about a French plate, the difference between two prompts says a lot.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { totalsFromEstimation } from '@mioum/contracts';
import { AgentService } from '../src/ai/agent.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { PHOTO_SYSTEM_PROMPT, buildPhotoMessage } from '../src/analysis/photo-prompt';
import { IncrementalItemParser } from '../src/analysis/item-stream';
import { CIQUAL_TOOL, ground } from '../src/analysis/ciqual';
import {
  photoEstimationItemSchema,
  photoEstimationJsonSchema,
  photoEstimationSchema,
} from '../src/analysis/schema';
import { localMoment } from '../src/analysis/clock';

interface PhotoCase {
  id: string;
  kcal: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  /** The plate as weighed, oil and dressing included. */
  massG: number;
}

async function scoreCase(agent: AgentService, testCase: PhotoCase) {
  const file = resolve(__dirname, 'photos', `${testCase.id}.png`);
  if (!existsSync(file)) throw new Error(`${testCase.id}: photo missing, run eval:photos first`);

  const started = Date.now();
  let firstItemMs: number | null = null;
  const parser = new IncrementalItemParser();

  const stream = agent.stream<unknown>({
    system: PHOTO_SYSTEM_PROMPT,
    effort: 'medium',
    text: buildPhotoMessage({
      eatenAtLabel: localMoment(new Date(2026, 8, 10, 12, 0, 0)),
      note: undefined,
      depth: undefined,
      recentCorrections: [],
      habits: '',
      portions: '',
    }),
    image: { base64: readFileSync(file).toString('base64'), mediaType: 'image/png' },
    schema: photoEstimationJsonSchema(),
    tools: [CIQUAL_TOOL],
  });

  let step = await stream.next();
  while (step.done !== true) {
    if (firstItemMs === null) {
      for (const candidate of parser.push(step.value)) {
        if (photoEstimationItemSchema.safeParse(candidate).success) {
          firstItemMs = Date.now() - started;
          break;
        }
      }
    }
    step = await stream.next();
  }
  const totalMs = Date.now() - started;

  if (step.value.parsed === null) return { id: testCase.id, failed: true as const, reason: 'no answer' };
  const parsed = photoEstimationSchema.safeParse(step.value.parsed);
  if (!parsed.success) return { id: testCase.id, failed: true as const, reason: 'unparseable' };

  const totals = totalsFromEstimation(ground(parsed.data));
  // Every line counts toward the weight, doubtful ones too: the scale weighed the whole plate.
  const grams = parsed.data.items.reduce((total, item) => total + item.grams, 0);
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
    predictedMassG: Math.round(grams),
    massError: error(grams, testCase.massG),
    massBias: (grams - testCase.massG) / testCase.massG,
    firstItemMs,
    totalMs,
    model: step.value.model,
  };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length === 0 ? 0 : sorted[Math.floor(sorted.length / 2)];
}

async function main(): Promise<void> {
  const runs = Math.max(1, Number(process.argv[2] ?? 1));
  const dataset = JSON.parse(readFileSync(resolve(__dirname, 'photo-dataset.json'), 'utf8')) as {
    cases: PhotoCase[];
  };

  // Nothing here is priced, so the database client is never connected.
  const agent = new AgentService(new ConfigService(process.env), new PrismaService());
  agent.onModuleInit();
  // Without a token every call ends before any answer, and each dish would read as a failure.
  if (!agent.available()) {
    throw new Error('no model token: set CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_ACCESS_TOKEN in services/api/.env');
  }
  const results = [];

  for (let run = 1; run <= runs; run += 1) {
    for (const testCase of dataset.cases) {
      const result = await scoreCase(agent, testCase);
      results.push(result);
      if (result.failed) {
        console.log(`${run} ${result.id.padEnd(18)} ${result.reason.toUpperCase()}`);
        continue;
      }
      console.log(
        `${run} ${result.id.padEnd(18)} ${String(result.predictedKcal).padStart(5)} vs ${String(
          Math.round(result.expectedKcal),
        ).padStart(5)}  ${(result.kcalError * 100).toFixed(1).padStart(5)}%  first ${
          result.firstItemMs ?? '-'
        } ms  total ${result.totalMs} ms  mass ${result.predictedMassG} vs ${Math.round(testCase.massG)} g`,
      );
    }
  }

  const scored = results.filter((result) => !result.failed);
  const mean = (pick: (r: (typeof scored)[number]) => number) =>
    scored.reduce((total, r) => total + pick(r), 0) / scored.length;

  console.log('\n--- summary ---');
  console.log(`runs             ${runs}`);
  console.log(`cases scored     ${scored.length}/${results.length}`);
  console.log(`kcal MAPE        ${(mean((r) => r.kcalError) * 100).toFixed(1)}%`);
  console.log(`protein MAPE     ${(mean((r) => r.proteinError) * 100).toFixed(1)}%`);
  console.log(`carb MAPE        ${(mean((r) => r.carbError) * 100).toFixed(1)}%`);
  console.log(`fat MAPE         ${(mean((r) => r.fatError) * 100).toFixed(1)}%`);
  console.log(`mass MAPE        ${(mean((r) => r.massError) * 100).toFixed(1)}%`);
  console.log(`mass bias        ${(mean((r) => r.massBias) * 100).toFixed(1)}%`);
  console.log(`first item p50   ${median(scored.flatMap((r) => (r.firstItemMs === null ? [] : [r.firstItemMs])))} ms`);
  console.log(`total p50        ${median(scored.map((r) => r.totalMs))} ms`);
  console.log(`model            ${scored[0]?.model ?? 'none'}`);
}

void main();
