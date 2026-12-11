/**
 * Scores the photo analysis against weighed dishes, on the same path a scan
 * takes in production, minus the person's own habits and corrections.
 *
 * Every run spends real money, so it is never part of the CI suite:
 *   bun run --filter @gloups/server eval:photos     (once, fetches the photos)
 *   bun run --filter @gloups/server eval:photo [runs]
 *
 * Nutrition5k is a US cafeteria shot from above: the absolute error says little
 * about a French plate, the difference between two prompts says a lot.
 */
import { BunServices } from '@effect/platform-bun';
import {
  Array as Arr,
  Clock,
  Config,
  Console,
  Effect,
  FileSystem,
  Number as Num,
  Option,
  Path,
  Result,
  Schema,
  String as Str,
} from 'effect';
import { FetchHttpClient } from 'effect/http';
import { modelConfig } from '../src/config';
import { totalsFromEstimation, safeParse } from '@gloups/contracts';
import type { Agent } from '../src/ai/agent';
import { makeClaudeAgent } from '../src/ai/claude-agent';
import { PHOTO_SYSTEM_PROMPT, buildPhotoMessage } from '../src/logging/infrastructure/analysis/photo-prompt';
import { IncrementalItemParser } from '../src/logging/infrastructure/analysis/item-stream';
import { CIQUAL_TOOL, ground } from '../src/logging/infrastructure/analysis/ciqual';
import {
  photoEstimationItemSchema,
  photoEstimationJsonSchema,
  photoEstimationSchema,
} from '../src/logging/infrastructure/analysis/schema';
import { localMoment } from '../src/logging/infrastructure/analysis/clock';
import { dateAt } from '../src/shared/domain/wall-clock';
import { fromJson } from '../src/shared/domain/json';

/**
 * What a phone's depth sensor would report for these photos, set with
 * EVAL_DEPTH=1. The dataset's camera hangs 35.9 cm over the tray and one pixel
 * covers 5.957e-3 cm², so the 640-pixel frame is 49 cm wide at the plate.
 */
const OVERHEAD_DEPTH = { distanceCm: 35.9, frameWidthCm: 640 * Math.sqrt(5.957e-3) };

/**
 * What the provider says each call used, read off its own stream, so a run
 * also tells the price of a photo. Tokens written to and read from the cache
 * are counted apart from the rest of the input.
 */
const used = { calls: 0, input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };

/** The fetch the HTTP client sends with, reading each answer's usage on the way back. */
function countingUsage(send: typeof globalThis.fetch): typeof globalThis.fetch {
  return ((...args: Parameters<typeof globalThis.fetch>) =>
    send(...args).then((response) => {
      if (response.body === null) return response;
      const [ours, theirs] = response.body.tee();
      used.calls += 1;
      void new Response(ours).text().then((stream) => {
        const last = (field: string) =>
          Number([...Str.matchAll(stream, new RegExp(`"${field}":(\\d+)`, 'g'))].at(-1)?.[1] ?? 0);
        used.input += last('input_tokens');
        used.cacheWrite += last('cache_creation_input_tokens');
        used.cacheRead += last('cache_read_input_tokens');
        used.output += last('output_tokens');
      });
      return new Response(theirs, response);
    })) as typeof globalThis.fetch;
}

class PhotoEvalError extends Schema.TaggedError<PhotoEvalError, { readonly brand: unique symbol }>()(
  'PhotoEvalError',
  { message: Schema.String },
) {}

interface PhotoCase {
  id: string;
  kcal: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  /** The plate as weighed, oil and dressing included. */
  massG: number;
}

const scoreCase = Effect.fnUntraced(function* (agent: Agent['Service'], testCase: PhotoCase) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.resolve(__dirname, 'photos', `${testCase.id}.png`);
  if (!(yield* fs.exists(file)))
    return yield* PhotoEvalError.make({ message: `${testCase.id}: photo missing, run eval:photos first` });

  const started = yield* Clock.currentTimeMillis;
  let firstItemMs: number | null = null;
  let parser = new IncrementalItemParser();

  const image = yield* fs.readFile(file);
  const effort = yield* Config.String('EVAL_EFFORT').pipe(Config.withDefault('medium'));
  const depth = yield* Config.String('EVAL_DEPTH').pipe(Config.withDefault(''));
  const asked = agent.stream<unknown>(
    {
      system: PHOTO_SYSTEM_PROMPT,
      effort: effort as 'low' | 'medium' | 'high',
      language: 'fr',
      text: buildPhotoMessage({
        // Noon in Paris, which is two hours ahead of UTC in September.
        eatenAtLabel: localMoment(dateAt('2026-09-10T12:00:00+02:00'), 'Europe/Paris'),
        note: undefined,
        depth: depth === '1' ? OVERHEAD_DEPTH : undefined,
        recentCorrections: [],
        habits: '',
        portions: '',
      }),
      image: { base64: Buffer.from(image).toString('base64'), mediaType: 'image/png' },
      schema: photoEstimationJsonSchema(),
      tools: [CIQUAL_TOOL],
    },
    (delta) =>
      Effect.map(Clock.currentTimeMillis, (now) => {
        if (firstItemMs !== null) return;
        if (delta === null) {
          parser = new IncrementalItemParser();
          return;
        }
        for (const candidate of parser.push(delta)) {
          if (safeParse(photoEstimationItemSchema, candidate).success) {
            firstItemMs = now - started;
            break;
          }
        }
      }),
  );
  // A refused call counts against the model, and the rest of the set still runs.
  const answer = yield* Effect.result(asked);
  const totalMs = (yield* Clock.currentTimeMillis) - started;
  if (Result.isFailure(answer)) {
    return { id: testCase.id, failed: true as const, reason: 'provider error' };
  }

  if (answer.success.parsed === null) return { id: testCase.id, failed: true as const, reason: 'no json' };
  const parsed = safeParse(photoEstimationSchema, answer.success.parsed);
  if (!parsed.success) {
    return { id: testCase.id, failed: true as const, reason: `schema ${parsed.error.message}` };
  }

  const totals = totalsFromEstimation(ground(parsed.data));
  // Every line counts toward the weight, doubtful ones too: the scale weighed the whole plate.
  const grams = Arr.reduce(parsed.data.items, 0, (total, item) => total + item.grams);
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
    predictedMassG: Math.round(grams),
    massError: error(grams, testCase.massG),
    massBias: (grams - testCase.massG) / testCase.massG,
    firstItemMs,
    totalMs,
    model: answer.success.model,
  };
});

function median(values: number[]): number {
  const sorted = Arr.sort(values, Num.Order);
  return sorted.length === 0 ? 0 : sorted[Math.floor(sorted.length / 2)];
}

const main = Effect.gen(function* () {
  const runs = Math.max(1, Number(process.argv[2] ?? 1));
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dataset = (yield* fs.readFileString(path.resolve(__dirname, 'photo-dataset.json')).pipe(
    Effect.flatMap(fromJson),
  )) as { cases: PhotoCase[] };
  const config = yield* modelConfig;
  const agent = makeClaudeAgent(config);
  // Without a token every call ends before any answer, and each dish would read as a failure.
  if (!agent.available()) {
    return yield* PhotoEvalError.make({
      message:
        'no model token: set ANTHROPIC_API_KEY in packages/gloups-server/.env',
    });
  }
  const results = [];

  for (let run = 1; run <= runs; run += 1) {
    for (const testCase of dataset.cases) {
      const result = yield* scoreCase(agent, testCase);
      results.push(result);
      if (result.failed) {
        yield* Console.log(`${run} ${Str.padEnd(result.id, 18)} ${Str.toUpperCase(result.reason)}`);
        continue;
      }
      yield* Console.log(
        `${run} ${Str.padEnd(result.id, 18)} ${Str.padStart(String(result.predictedKcal), 5)} vs ${Str.padStart(
          String(Math.round(result.expectedKcal)),
          5,
        )}  ${Str.padStart((result.kcalError * 100).toFixed(1), 5)}%  first ${
          result.firstItemMs ?? '-'
        } ms  total ${result.totalMs} ms  mass ${result.predictedMassG} vs ${Math.round(testCase.massG)} g`,
      );
    }
  }

  const scored = Arr.filter(results, (result) => !result.failed);
  const mean = (pick: (r: (typeof scored)[number]) => number) =>
    Arr.reduce(scored, 0, (total, r) => total + pick(r)) / scored.length;

  yield* Console.log('\n--- summary ---');
  yield* Console.log(`runs             ${runs}`);
  yield* Console.log(`cases scored     ${scored.length}/${results.length}`);
  yield* Console.log(`kcal MAPE        ${(mean((r) => r.kcalError) * 100).toFixed(1)}%`);
  yield* Console.log(`protein MAPE     ${(mean((r) => r.proteinError) * 100).toFixed(1)}%`);
  yield* Console.log(`carb MAPE        ${(mean((r) => r.carbError) * 100).toFixed(1)}%`);
  yield* Console.log(`fat MAPE         ${(mean((r) => r.fatError) * 100).toFixed(1)}%`);
  yield* Console.log(`mass MAPE        ${(mean((r) => r.massError) * 100).toFixed(1)}%`);
  yield* Console.log(
    `tokens per dish  input ${Math.round(used.input / results.length)}, cache write ${Math.round(
      used.cacheWrite / results.length,
    )}, cache read ${Math.round(used.cacheRead / results.length)}, output ${Math.round(
      used.output / results.length,
    )}, over ${(used.calls / results.length).toFixed(1)} calls`,
  );
  yield* Console.log(`mass bias        ${(mean((r) => r.massBias) * 100).toFixed(1)}%`);
  yield* Console.log(
    `first item p50   ${median(Arr.flatMap(scored, (r) => (r.firstItemMs === null ? [] : [r.firstItemMs])))} ms`,
  );
  yield* Console.log(`total p50        ${median(Arr.map(scored, (r) => r.totalMs))} ms`);
  yield* Console.log(`model            ${scored[0]?.model ?? 'none'}`);
});

/** Every call the agent sends goes through the counting fetch. */
const counted = Effect.gen(function* () {
  const send = yield* FetchHttpClient.Fetch;
  return yield* main.pipe(Effect.provideService(FetchHttpClient.Fetch, countingUsage(send)));
});

await counted.pipe(Effect.scoped, Effect.provide(BunServices.layer), Effect.runPromise);
