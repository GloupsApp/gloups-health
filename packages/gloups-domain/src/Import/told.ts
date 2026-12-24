import type * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Order from 'effect/Order';

/** An event, and when it was first recorded. */
export interface Told<Event> {
  readonly event: Event;
  readonly at: number;
}

/** One history to import: what an aggregate's `import` takes. */
export interface History<Name extends string, Aggregate extends Domain.Aggregate.Any, Id extends string> {
  readonly aggregate: Name;
  readonly id: Id;
  readonly events: ReadonlyArray<{ readonly event: Domain.Aggregate.EventOf<Aggregate>; readonly at: DateTime.Utc }>;
}

/**
 * No row says which language something was asked in. Only the policies read it,
 * and none of them wakes for an import. Most of it was in French.
 */
export const LANGUAGE = 'fr';

const byTime = Order.mapInput(Order.Number, ({ at }: { readonly at: number }) => at);

/** In time order, as an import must be. Of one instant, the first told comes first. */
export function inTime<T extends Told<unknown>>(told: readonly T[]) {
  return Arr.map(Arr.sort(told, byTime), ({ at, event }: { readonly event: T['event']; readonly at: number }) => ({
    event,
    at: DateTime.makeUnsafe(at),
  }));
}
