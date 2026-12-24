import { TurnId } from "@gloups/domain/Coach/Turn.id";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import { Language } from "@gloups/domain/rules/language";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

/** Why a question was not taken: the free plan has none left, or anything else. */
export const Refused = Schema.TaggedStruct("Refused", {
  reason: Schema.Literals(["error", "quota"]),
});

/**
 * Asks the coach. The answer is written to the turn's sheet, whoever watches.
 *
 * Once sent, the question goes to its end even if the page closes, so it is
 * there when the person comes back. Sent twice under one name, it is one
 * question.
 */
export class AskTurn extends Command.Service<AskTurn>()("coach/AskTurn", {
  args: { language: Language, message: Schema.String, turn: TurnId },
  error: Refused,
  success: Schema.Void,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      GloupsApi.Client,
      (api) => (question) =>
        api.AskCoach(question).pipe(
          // The answer before is over a moment before the next can begin.
          Effect.retry({
            schedule: Schedule.spaced("300 millis"),
            times: 10,
            while: Predicate.isTagged("TurnOpen"),
          }),
          // Only for the time out: whoever asked cannot cut it.
          Effect.interruptible,
          Effect.timeout("30 seconds"),
          Effect.mapError((error) =>
            Refused.make({
              reason: Predicate.isTagged(error, "QuotaExhausted")
                ? "quota"
                : "error",
            })
          ),
          Effect.catchDefect(() =>
            Effect.fail(Refused.make({ reason: "error" }))
          ),
          Effect.asVoid,
          Effect.uninterruptible
        )
    )
  );
}
