import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Num from "effect/Number";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

/**
 * Whether what a session keeps open still is. It writes to the phone as it
 * closes, so whoever empties the phone has to wait for it.
 */
export class OpenJournal extends Context.Service<
  OpenJournal,
  {
    /** Holds it open for as long as the scope is. */
    readonly hold: Effect.Effect<void, never, Scope.Scope>;
    readonly closed: Effect.Effect<void>;
  }
>()("@gloups/mobile/session/services/OpenJournal") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const held = yield* SubscriptionRef.make(0);

      return OpenJournal.of({
        closed: SubscriptionRef.changes(held).pipe(
          Stream.takeUntil((count) => count === 0),
          Stream.runDrain
        ),
        hold: Effect.acquireRelease(
          SubscriptionRef.update(held, Num.increment),
          () => SubscriptionRef.update(held, Num.decrement)
        ),
      });
    })
  );
}
