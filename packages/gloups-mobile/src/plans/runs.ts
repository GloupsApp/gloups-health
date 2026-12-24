// One request to the kitchen's model, from the question to its answer.
import { QuotaExhausted } from "@gloups/domain/Account/QuotaExhausted.rejection";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import { AskKitchen } from "@gloups/domain/Kitchen/AskKitchen.command";
import { KitchenRunId, runName } from "@gloups/domain/Kitchen/KitchenRun.id";
import { RunState, unasked } from "@gloups/domain/Kitchen/KitchenRun.state";
import { PersonId } from "@gloups/domain/Person.id";
import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as Query from "effect/ui/Query";

/** A reply that takes longer is lost. */
export const REPLY_TIMEOUT = "30 seconds";

/** What can be asked of the kitchen. */
export const KitchenWish = AskKitchen.fields.wish;
export type KitchenWish = typeof KitchenWish.Type;

/** Why nothing was asked: no request is left this week, or nobody answered. */
export const AskFailure = Schema.Literals(["quota", "error"]);
export type AskFailure = typeof AskFailure.Type;

const BATCH = "batch";

/** A session and a dish of it go by one name: the batch page follows the latest. */
const kindOf = ({ _tag }: KitchenWish) =>
  _tag === "Batch" || _tag === "Dish" ? BATCH : Str.toLowerCase(_tag);

/** The latest question about a session among all those of the kitchen. */
export const latestBatchRun = (runs: readonly string[]): KitchenRunId | null =>
  Arr.findLast(runs, (run) => Str.startsWith(runName(run), `${BATCH}-`)).pipe(
    Option.map((run) => KitchenRunId.make(run)),
    Option.getOrNull
  );

/**
 * Asks for meals, and answers the run that writes them. Once it began it goes
 * to its end, even if the screen closes.
 */
export class AskForMeals extends Command.Service<AskForMeals>()(
  "plans/AskForMeals",
  {
    args: {
      person: PersonId,
      wish: KitchenWish,
      language: AskKitchen.fields.language,
      /**
       * The run of the same question, when its answer was lost: asked again
       * under its name, it never costs a second request.
       */
      again: Schema.NullOr(KitchenRunId),
    },
    success: KitchenRunId,
    error: Schema.TaggedStruct("NotAsked", {
      reason: AskFailure,
      run: KitchenRunId,
    }),
  }
) {
  static readonly layer = this.toLayer(
    Effect.map(GloupsApi.Client, (api) =>
      Effect.fnUntraced(function* ({ again, language, person, wish }) {
        const name = yield* Effect.sync(() => SecureRandom.uuidV4Unsafe());
        const run =
          again ?? KitchenRunId.make(`${person}.${kindOf(wish)}-${name}`);

        return yield* api
          .AskKitchen(AskKitchen.make({ language, run, wish }), {
            commandId: run,
          })
          .pipe(
            Effect.timeout(REPLY_TIMEOUT),
            Effect.as(run),
            Effect.catchCause((cause) =>
              Effect.fail({
                _tag: "NotAsked" as const,
                reason: cause.pipe(
                  Cause.findErrorOption,
                  Option.exists(Schema.is(QuotaExhausted))
                )
                  ? ("quota" as const)
                  : ("error" as const),
                run,
              })
            )
          );
      }, Effect.uninterruptible)
    )
  );
}

/**
 * What a run has written so far, for as long as someone looks. When the network
 * goes, what was written stays, marked as waiting, until it is back: the server
 * goes on by itself meanwhile.
 */
export class KitchenRuns extends Query.StreamService<KitchenRuns>()(
  "plans/KitchenRuns",
  { args: { run: KitchenRunId }, success: RunState }
) {
  static readonly layer = this.toLayer(
    Effect.map(
      GloupsApi.Client,
      (api) =>
        ({ run }) =>
          api.KitchenRunSheet.watch(run).pipe(
            Stream.tapError(() => Query.reconnecting),
            Stream.retry(Schedule.spaced("5 seconds")),
            Stream.map(({ state }) => state ?? unasked),
            // It is tried again for as long as it fails.
            Stream.orDie
          )
    )
  );
}
