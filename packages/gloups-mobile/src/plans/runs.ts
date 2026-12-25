// One request to the kitchen's model, from the question to its answer.
import { QuotaExhausted } from "@gloups/domain/Account/QuotaExhausted.rejection";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import { AskKitchen } from "@gloups/domain/Kitchen/AskKitchen.command";
import { CancelRun } from "@gloups/domain/Kitchen/CancelRun.command";
import { KitchenRunId, runName } from "@gloups/domain/Kitchen/KitchenRun.id";
import { RunState, unasked } from "@gloups/domain/Kitchen/KitchenRun.state";
import { PersonId } from "@gloups/domain/Person.id";
import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Option from "effect/Option";
import { isTagged } from "effect/Predicate";
import * as Result from "effect/Result";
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

type Api = Effect.Success<typeof GloupsApi.Client>;

interface Asker {
  readonly person: PersonId;
  readonly language: AskKitchen["language"];
}

/** Why a question was not taken, and the run it would have had. */
const NotAsked = Schema.TaggedStruct("NotAsked", {
  reason: AskFailure,
  run: KitchenRunId,
});

/**
 * Stops the session asked for before this one, when it is still being written:
 * it would come after, and take the place of the one the person wants now.
 * Behind the answer, which it must not hold back.
 */
const stopBefore = (api: Api, person: PersonId, run: KitchenRunId) =>
  api.CookingSheet.snapshot(person).pipe(
    Effect.map(({ state }) =>
      latestBatchRun(Arr.takeWhile(state?.runs ?? [], (one) => one !== run))
    ),
    Effect.flatMap((before) =>
      before === null
        ? Effect.void
        : api.CancelRun(CancelRun.make({ run: before }), {
            commandId: `${runName(run)}-instead`,
          })
    ),
    Effect.timeout(REPLY_TIMEOUT),
    // What it does twice, it does once.
    Effect.retry({ schedule: Schedule.spaced("5 seconds"), times: 20 }),
    Effect.ignoreCause,
    Effect.forkDetach
  );

/** One question, taken by the server or not. */
const asked = Effect.fnUntraced(function* ({
  again,
  api,
  language,
  person,
  wish,
}: Asker & {
  readonly api: Api;
  readonly wish: KitchenWish;
  readonly again: KitchenRunId | null;
}) {
  const name = yield* Effect.sync(() => SecureRandom.uuidV4Unsafe());
  const run = again ?? KitchenRunId.make(`${person}.${kindOf(wish)}-${name}`);

  yield* api
    .AskKitchen(AskKitchen.make({ language, run, wish }), { commandId: run })
    .pipe(
      Effect.timeout(REPLY_TIMEOUT),
      Effect.catchCause((cause) =>
        Effect.fail(
          NotAsked.make({
            reason: cause.pipe(
              Cause.findErrorOption,
              Option.exists(Schema.is(QuotaExhausted))
            )
              ? "quota"
              : "error",
            run,
          })
        )
      )
    );

  if (isTagged(wish, "Batch")) {
    yield* stopBefore(api, person, run);
  }

  return run;
});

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
    error: NotAsked,
  }
) {}

export const AskForMealsLive = AskForMeals.toLayer(
  Effect.map(
    GloupsApi.Client,
    (api) => (question) => Effect.uninterruptible(asked({ ...question, api }))
  )
);

/** A question and its run. Asked again under that name, it is the same one. */
export const NamedQuestion = Schema.Struct({
  run: KitchenRunId,
  wish: KitchenWish,
});

/** What became of several questions: those taken, and the one that was not. */
export const AskedInTurn = Schema.Struct({
  began: Schema.Array(NamedQuestion),
  refused: Schema.NullOr(
    Schema.Struct({ ...NamedQuestion.fields, reason: AskFailure })
  ),
});

/**
 * Asks for each of these in turn, up to one that is not taken. It answers for
 * all of them at once: a screen that closes after the first question, on a slow
 * network, would never send the second.
 */
export class AskInTurn extends Command.Service<AskInTurn>()("plans/AskInTurn", {
  args: {
    person: PersonId,
    wishes: Schema.Array(KitchenWish),
    language: AskKitchen.fields.language,
    lost: Schema.NullOr(NamedQuestion),
  },
  success: AskedInTurn,
}) {}

export const AskInTurnLive = AskInTurn.toLayer(
  Effect.map(GloupsApi.Client, (api) =>
    Effect.fnUntraced(function* ({ language, lost, person, wishes }) {
      const began: (typeof NamedQuestion.Type)[] = [];

      for (const wish of wishes) {
        const again =
          lost !== null && Equal.equals(lost.wish, wish) ? lost.run : null;
        const outcome = yield* Effect.result(
          asked({ again, api, language, person, wish })
        );

        if (Result.isFailure(outcome)) {
          const { reason, run } = outcome.failure;

          return { began, refused: { reason, run, wish } };
        }

        began.push({ run: outcome.success, wish });
      }

      return { began, refused: null };
    }, Effect.uninterruptible)
  )
);

/** Why a run that ended wrote nothing. */
export const breakdownOf = ({ failure }: RunState): "error" | "usedUp" =>
  failure === "ai_used_up" ? "usedUp" : "error";

/**
 * What a run has written so far, for as long as someone looks. When the network
 * goes, what was written stays, marked as waiting, until it is back: the server
 * goes on by itself meanwhile.
 */
export class KitchenRuns extends Query.StreamService<KitchenRuns>()(
  "plans/KitchenRuns",
  { args: { run: KitchenRunId }, success: RunState }
) {}

export const KitchenRunsLive = KitchenRuns.toLayer(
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
