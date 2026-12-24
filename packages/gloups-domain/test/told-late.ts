import type * as Policy from '@alchemy.run/domain/Policy';
import type * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { sam } from './Day.fixtures.ts';

/** A policy that hears of each event late: Sam did this meanwhile. */
export const toldLate = <Id, Trigger, Needs, E, R>({
  live,
  meanwhile,
  policy,
}: {
  readonly policy: Context.Key<Id, Policy.Handler<Trigger>>;
  readonly live: Layer.Layer<Id, never, Needs>;
  readonly meanwhile: Effect.Effect<unknown, E, R>;
}) =>
  Layer.effect(
    policy,
    Effect.gen(function* () {
      const handle = yield* policy;
      const context = yield* Effect.context<Exclude<R, CurrentPerson>>();
      const before = meanwhile.pipe(
        Effect.orDie,
        Effect.provideService(CurrentPerson, { personId: sam }),
        Effect.provideContext(context),
      );
      return (trigger: Trigger) => Effect.andThen(before, handle(trigger));
    }),
  ).pipe(Layer.provide(live));
