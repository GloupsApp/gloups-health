import * as Domain from '@alchemy.run/domain';
import { expect, it } from '@effect/vitest';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';

import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { AskKitchen } from '../src/Kitchen/AskKitchen.command.ts';
import { AskingKitchen } from '../src/Kitchen/AskingKitchen.decision.ts';
import { CancelRun } from '../src/Kitchen/CancelRun.command.ts';
import { KitchenRun } from '../src/Kitchen/KitchenRun.aggregate.ts';
import { KitchenRunId } from '../src/Kitchen/KitchenRun.id.ts';
import { sam } from './Day.fixtures.ts';
import { handlers, KitchenModel, request, writer } from './Kitchen.fixtures.ts';

const run = KitchenRunId.make('sam.r-1');

// On a real clock, which a story has none of: the policy looks at its run each second.
it.live('a model thinking in silence is dropped once its run is stopped', () =>
  Effect.gen(function* () {
    const asked = yield* Deferred.make<boolean>();
    const dropped = yield* Deferred.make<void>();
    const silent = Stream.fromEffect(
      asked.pipe(
        Deferred.succeed(true),
        Effect.andThen(Effect.never),
        Effect.onInterrupt(() => Deferred.succeed(dropped, undefined)),
      ),
    );
    const model = KitchenModel.layer(handlers.pipe(Layer.provide(writer({ batch: () => silent })))).pipe(
      Layer.provide(Domain.InMemory),
    );
    yield* Effect.gen(function* () {
      const asking = yield* AskingKitchen;
      const runs = yield* KitchenRun;
      yield* asking.send(AskKitchen.make({ run, wish: { _tag: 'Batch', ...request }, language: 'en' }));
      yield* Deferred.await(asked);
      yield* runs.send(CancelRun.make({ run }));
      yield* Deferred.await(dropped).pipe(Effect.timeout('5 seconds'));
      const { status } = yield* runs.get(run);
      expect(status).toBe('cancelled');
    }).pipe(Effect.provideService(CurrentPerson, { personId: sam }), Effect.provide(model));
  }),
);
