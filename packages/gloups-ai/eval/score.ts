/** What the two evaluations share: the ports they ask, and how an answer is held against the truth. */
import { EstimateCache } from '@gloups/domain/Ai/EstimateCache';
import type { Estimation } from '@gloups/domain/Ai/Estimation';
import type { AiFailure } from '@gloups/domain/Ai/Failure';
import { type Spend, SpendLedger } from '@gloups/domain/Ai/SpendLedger';
import { foodOf } from '@gloups/domain/Reading/food-of';
import { atWallClock } from '@gloups/domain/rules/calendar';
import { type MealTotals, totalsOf } from '@gloups/domain/rules/meal';
import { Array as Arr, Console, Context, Effect, Layer, Number as Num, Option, Schema, String as Str } from 'effect';
import { Flag } from 'effect/cli';
import { FetchHttpClient } from 'effect/http';

import { type AiLayer, aiLive } from '../src/live.ts';
import { aiProvider } from '../src/provider.ts';
import { AiScripted } from '../src/scripted.ts';
import { workersAiOverHttp } from './workers-ai.ts';

const TIME_ZONE = 'Europe/Paris';

/** Someone nothing is known of, so the prompt alone is scored. */
export const nobody = {
  language: 'fr',
  person: null,
  record: { timeZone: TIME_ZONE, corrections: [], meals: [], fixes: [] },
} as const;

/** The same day each time: the prompt names it. */
export const eatenAt = (hour: number): number => atWallClock('2026-09-10', hour * 60, TIME_ZONE);

/** Every other call would end the same way, and read as a wrong estimate. */
export class NothingLeft extends Schema.TaggedError<NothingLeft, { readonly brand: unique symbol }>()('NothingLeft', {
  message: Schema.String,
}) {}

/** What each provider is asked with. */
const ACCESS = {
  anthropic: 'ANTHROPIC_API_KEY',
  cloudflare: 'CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN, a token that may read and edit Workers AI',
};

/**
 * A refused call counts against the model, and the rest of the set still runs,
 * but not without a key, nor once the free answers of the day are spent.
 */
export const reasonOf = Effect.fnUntraced(function* ({ code }: AiFailure) {
  if (code === 'ai_used_up') return yield* NothingLeft.make({ message: 'The free allowance of the day is used up. It is back after midnight UTC' });
  if (code !== 'ai_credential_invalid') return code;
  const provider = yield* aiProvider;
  return yield* NothingLeft.make({ message: `The provider refuses the key: set ${ACCESS[provider]}, or ask for --scripted` });
});

export const scriptedFlag = Flag.Boolean('scripted').pipe(
  Flag.withDefault(false),
  Flag.withDescription('Asks for the invented answers of AiScripted, which are free and score badly'),
);

/** What the calls of this run used so far. */
export class Spent extends Context.Service<Spent, Spend[]>()('@gloups/ai/eval/score/Spent') {}

/** The ports to score. No answer is kept from one run to the next. */
export const portsOf = ({ scripted }: { readonly scripted: boolean }) => {
  const ai: AiLayer = scripted ? AiScripted : aiLive(workersAiOverHttp);
  const ledger = Layer.effect(
    SpendLedger,
    Spent.pipe(Effect.map((spent) => ({ record: (spend) => Effect.sync(() => void spent.push(spend)) }))),
  );
  return ai.pipe(
    Layer.provide([
      FetchHttpClient.layer,
      ledger,
      Layer.succeed(EstimateCache, { read: () => Effect.succeedNone, write: () => Effect.void }),
    ]),
    Layer.provideMerge(Layer.sync(Spent, () => [])),
  );
};

/** The meal as it is known to be. */
export type Truth = Pick<MealTotals, 'carbG' | 'fatG' | 'proteinG'> & { readonly kcal: number };

/** How far off, as a share of what it should be. */
export const offBy = (...[actual, expected]: [actual: number, expected: number]): number =>
  Num.divide(Math.abs(actual - expected), expected).pipe(Option.getOrElse(() => 0));

export interface Score {
  readonly predictedKcal: number;
  readonly kcalError: number;
  readonly proteinError: number;
  readonly carbError: number;
  readonly fatError: number;
}

export function scoreOf(estimation: Estimation, ...[truth]: [truth: Truth]): Score {
  const totals = totalsOf({ items: Arr.map(estimation.items, foodOf), spread: 0 });
  return {
    predictedKcal: totals.totalKcal,
    kcalError: offBy(totals.totalKcal, truth.kcal),
    proteinError: offBy(totals.proteinG, truth.proteinG),
    carbError: offBy(totals.carbG, truth.carbG),
    fatError: offBy(totals.fatG, truth.fatG),
  };
}

export const mean = (values: readonly number[]): number =>
  Num.divide(Num.sumAll(values), values.length).pipe(Option.getOrElse(() => 0));
export const percent = (share: number): string => `${(share * 100).toFixed(1)}%`;

/** One figure of the summary. */
export const line = (...[name, value]: [name: string, value: string]) => Console.log(`${Str.padEnd(name, 17)}${value}`);

/** How one meal went: `croissant-cafe         245 vs   250    2.0%`, or why there is no answer to score. */
export const verdict = (meal: { readonly id: string; readonly truth: Truth; readonly score: Score | string }): string => {
  const { id, score, truth } = meal;
  const name = Str.padEnd(id, 20);
  if (typeof score === 'string') return `${name} FAILED ${score}`;
  const [predicted, expected] = [String(score.predictedKcal), String(Math.round(truth.kcal))];
  return `${name} ${Str.padStart(predicted, 5)} vs ${Str.padStart(expected, 5)}  ${Str.padStart(percent(score.kcalError), 6)}`;
};

/** The mean error on each figure, which is what a change of prompt is judged on. */
export const summary = Effect.fnUntraced(function* (scores: readonly Score[], ...[asked]: [asked: number]) {
  yield* Console.log('\n--- summary ---');
  yield* line('cases scored', `${scores.length}/${asked}`);
  yield* line('kcal MAPE', percent(mean(Arr.map(scores, ({ kcalError }) => kcalError))));
  yield* line('protein MAPE', percent(mean(Arr.map(scores, ({ proteinError }) => proteinError))));
  yield* line('carb MAPE', percent(mean(Arr.map(scores, ({ carbError }) => carbError))));
  yield* line('fat MAPE', percent(mean(Arr.map(scores, ({ fatError }) => fatError))));
});

/** What one meal took of the model, on average, and what the whole run cost. */
export const usage = Effect.fnUntraced(function* (meals: number) {
  const spent = yield* Spent;
  const each = (pick: (spend: Spend) => number) => Math.round(Num.sumAll(Arr.map(spent, pick)) / meals);
  const input = each(({ inputTokens }) => inputTokens);
  const cacheWrite = each(({ cacheWriteTokens }) => cacheWriteTokens);
  const cacheRead = each(({ cachedTokens }) => cachedTokens);
  const output = each(({ outputTokens }) => outputTokens);
  yield* line('tokens a meal', `input ${input} (cache write ${cacheWrite}, cache read ${cacheRead}), output ${output}`);
  yield* line('calls a meal', (spent.length / meals).toFixed(1));
  yield* line('cost', `$${Num.sumAll(Arr.map(spent, ({ costUsd }) => costUsd)).toFixed(4)}`);
  yield* line('model', Arr.isReadonlyArrayNonEmpty(spent) ? spent[0].model : 'none');
});
