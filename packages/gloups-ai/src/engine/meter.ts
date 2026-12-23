import { type Spend, SpendLedger } from '@gloups/domain/Ai/SpendLedger';
import * as Cause from 'effect/Cause';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Metric from 'effect/Metric';
import * as Stream from 'effect/Stream';
import { LanguageModel, type Response } from 'effect/ai';

/**
 * List prices in dollars per million tokens, for prompts under 100,000 tokens,
 * which every Gloups prompt is. Cached is input read back from the provider's
 * cache. A model missing here is recorded with its tokens and no price.
 */
const PRICES: Readonly<Record<string, { input: number; cached: number; output: number }>> = {
  'claude-haiku-5-5': { input: 0.1, cached: 0.01, output: 0.5 },
  'claude-sonnet-5-5': { input: 2, cached: 0.1, output: 10 },
  'claude-opus-5-5': { input: 4, cached: 0.2, output: 20 },
};
/** What writing to that cache costs, against plain input. */
const CACHE_WRITE = 1.25;
/** What asking for inference in the United States adds to the list price. */
const US_INFERENCE = 1.1;

type Tokens = Pick<Spend, 'cacheWriteTokens' | 'cachedTokens' | 'inputTokens' | 'outputTokens'>;

function priceOf(model: string, tokens: Tokens): number {
  const price = PRICES[model];
  if (price === undefined) return 0;
  const plain = tokens.inputTokens - tokens.cachedTokens - tokens.cacheWriteTokens;
  const dollars =
    (plain + tokens.cacheWriteTokens * CACHE_WRITE) * price.input +
    tokens.cachedTokens * price.cached +
    tokens.outputTokens * price.output;
  return (dollars / 1_000_000) * US_INFERENCE;
}

/* The API counts every other dependency under the last two names, with these labels. */
const modelRounds = Metric.counter('gloups_api_model_rounds_total', {
  description: 'Model rounds that reached their end, by how they ended.',
  incremental: true,
});
const dependencyOperations = Metric.counter('gloups_api_dependency_operations_total', {
  description: 'Calls to what the API depends on.',
  incremental: true,
});
const dependencyDuration = Metric.histogram('gloups_api_dependency_duration_seconds', {
  description: 'Seconds a call to a dependency took.',
  boundaries: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60],
});

/** `cancelled` when nobody waits for the answer any more, which is not a failure. */
const outcomeOf = (exit: Exit.Exit<unknown, unknown>) => {
  if (Exit.isSuccess(exit)) return 'ok';
  return Cause.hasInterruptsOnly(exit.cause) ? 'cancelled' : 'error';
};

/**
 * Traces, times and prices one call to the model. It writes a single row
 * however the call ends, as soon as one of its rounds has said what it used.
 */
export const metered =
  ({ model, person, purpose }: Pick<Spend, 'model' | 'person' | 'purpose'>) =>
  <A, E, R>(call: Stream.Stream<A, E, R>) =>
    Effect.gen(function* () {
      const ledger = yield* SpendLedger;
      // Taken now: a call that is cancelled settles outside of it.
      const span = yield* Effect.orDie(Effect.currentSpan);
      const startedAt = yield* Clock.currentTimeMillis;
      let tokens: Tokens | undefined;
      let reason: Response.FinishReason | 'none' = 'none';

      /** `none` is a round that closed without a reason. One that failed is not here: it shows as an error. */
      const roundEnded = (usage: 'missing' | 'reported') =>
        modelRounds.pipe(Metric.withAttributes({ operation: purpose, reason, usage }), Metric.update(1));

      const count = ({ reason: why, usage }: Response.FinishPartEncoded) => {
        reason = why;
        if (usage.outputTokens.total === undefined) return roundEnded('missing');
        tokens = {
          inputTokens: (tokens?.inputTokens ?? 0) + (usage.inputTokens.total ?? 0),
          outputTokens: (tokens?.outputTokens ?? 0) + usage.outputTokens.total,
          cachedTokens: (tokens?.cachedTokens ?? 0) + (usage.inputTokens.cacheRead ?? 0),
          cacheWriteTokens: (tokens?.cacheWriteTokens ?? 0) + (usage.inputTokens.cacheWrite ?? 0),
        };
        return roundEnded('reported');
      };

      const streamText: LanguageModel.ProviderTransformer['streamText'] = (parts) =>
        Stream.suspend(() => {
          let ended = false;
          return parts.pipe(
            // Chunk by chunk: a tool must not start before the end of its round is seen.
            Stream.mapArrayEffect((chunk) =>
              Effect.forEach(
                chunk,
                (part) => {
                  ended ||= part.type === 'finish' || part.type === 'error';
                  return part.type === 'finish' ? count(part) : Effect.void;
                },
                { concurrency: 1, discard: true },
              ).pipe(Effect.as(chunk)),
            ),
            Stream.onEnd(
              Effect.suspend(() => {
                if (ended) return Effect.void;
                reason = 'none';
                return roundEnded('missing');
              }),
            ),
          );
        });

      const settle = Effect.fnUntraced(function* (exit: Exit.Exit<unknown, unknown>) {
        const durationMs = (yield* Clock.currentTimeMillis) - startedAt;
        const outcome = outcomeOf(exit);
        const labels = { dependency: 'model', operation: purpose, outcome, provider: 'anthropic' };
        span.attribute('dependency.finish_reason', reason);
        span.attribute('dependency.outcome', outcome);
        yield* dependencyOperations.pipe(Metric.withAttributes(labels), Metric.update(1));
        yield* dependencyDuration.pipe(Metric.withAttributes(labels), Metric.update(durationMs / 1000));
        if (tokens === undefined) return;
        yield* ledger.record({ ...tokens, costUsd: priceOf(model, tokens), durationMs, model, person, purpose });
      });

      return call.pipe(
        // In place of the one around it, not inside: when a tool of the coach
        // asks the model for an estimate, only the estimate pays for it.
        Stream.provideService(LanguageModel.CurrentProviderTransformer, {
          generateText: (request) => request,
          streamText,
        }),
        Stream.onExit((exit: Exit.Exit<unknown, E>) => settle(exit)),
      );
    }).pipe(
      Stream.unwrap,
      Stream.withSpan(`model.${purpose}`, {
        kind: 'client',
        attributes: {
          'dependency.name': 'model',
          'dependency.operation': purpose,
          'dependency.provider': 'anthropic',
        },
      }),
    );
