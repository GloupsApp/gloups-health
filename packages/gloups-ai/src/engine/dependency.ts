import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Metric from 'effect/Metric';

/*
 * How the calls to what the API depends on are counted: the model here, the
 * food database and the store in the server, which uses this too.
 */

/** Seconds. */
export const DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

const operations = Metric.counter('gloups_api_dependency_operations_total', {
  description: 'Calls to what the API depends on.',
  incremental: true,
});
const duration = Metric.histogram('gloups_api_dependency_duration_seconds', {
  description: 'Seconds a call to a dependency took.',
  boundaries: DURATION_BUCKETS,
});

/** Fixed names: each becomes a metric label, so none ever holds a value. */
export interface Dependency {
  readonly dependency: string;
  readonly operation: string;
  readonly provider: string;
}

/** `cancelled` when nobody waits for the answer any more, which is not a failure. */
export function outcomeOf(exit: Exit.Exit<unknown, unknown>) {
  if (Exit.isSuccess(exit)) return 'ok';
  return Cause.hasInterruptsOnly(exit.cause) ? 'cancelled' : 'error';
}

/** Counts and times a call that ended this way. */
export const countDependency = Effect.fnUntraced(function* (
  { dependency, operation, provider }: Dependency,
  ended: { readonly outcome: ReturnType<typeof outcomeOf>; readonly seconds: number },
) {
  const labels = { dependency, operation, provider, outcome: ended.outcome };
  yield* operations.pipe(Metric.withAttributes(labels), Metric.update(1));
  yield* duration.pipe(Metric.withAttributes(labels), Metric.update(ended.seconds));
});
