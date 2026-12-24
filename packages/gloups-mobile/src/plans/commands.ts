import { Outbox } from "@gloups/client/Outbox";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { EatPlanned } from "@gloups/domain/Day/EatPlanned.command";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import { CallOffBatch } from "@gloups/domain/Kitchen/CallOffBatch.command";
import { ConfirmBatch } from "@gloups/domain/Kitchen/ConfirmBatch.command";
import { StartOver } from "@gloups/domain/Kitchen/StartOver.command";
import { PersonId } from "@gloups/domain/Person.id";
import { dayKey } from "@gloups/domain/rules/calendar";
import { PlannedMeal } from "@gloups/domain/rules/planned";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

import { KeepAll, newId, NotKept, notKept } from "#shopping/commands";
import { phoneZone } from "#sync/moments";

import { AskForMeals, AskInTurn, KitchenRuns, REPLY_TIMEOUT } from "./runs.ts";

/**
 * Tells the server what cannot wait for a network. Once it began it goes to its
 * end, even if the screen closes.
 */
export class Tell extends Command.Service<Tell>()("plans/Tell", {
  args: { said: Schema.Union([ConfirmBatch, CallOffBatch, StartOver]) },
  error: Schema.TaggedStruct("NotTold", {
    /** The server said no: a session is gone. Nobody answered, otherwise. */
    refused: Schema.Boolean,
  }),
  success: Schema.Void,
}) {
  static readonly layer = this.toLayer(
    Effect.map(GloupsApi.Client, (api) =>
      Effect.fnUntraced(function* ({ said }) {
        const commandId = yield* newId;
        const sent = Match.valueTags(said, {
          CallOffBatch: (one) => api.CallOffBatch(one, { commandId }),
          ConfirmBatch: (one) => api.ConfirmBatch(one, { commandId }),
          StartOver: (one) => api.StartOver(one, { commandId }),
        });

        yield* sent.pipe(
          Effect.timeout(REPLY_TIMEOUT),
          Effect.catchTag("BatchNotFound", () =>
            Effect.fail({ _tag: "NotTold" as const, refused: true })
          ),
          Effect.catchCause(() =>
            Effect.fail({ _tag: "NotTold" as const, refused: false })
          )
        );
      }, Effect.uninterruptible)
    )
  );
}

/** A planned meal was eaten, just now, whatever day it was planned for. */
export class EatPlan extends Command.Service<EatPlan>()("plans/EatPlan", {
  args: { person: PersonId, date: Schema.String, plan: PlannedMeal },
  error: NotKept,
  success: Schema.Void,
}) {
  static readonly layer = this.toLayer(
    Effect.map(Outbox, ({ add }) =>
      Effect.fnUntraced(
        function* ({ date, person, plan }) {
          const eatenAt = yield* Clock.currentTimeMillis;
          const zone = yield* phoneZone;
          const mealId = yield* newId;
          const commandId = yield* newId;
          const write = EatPlanned.make({
            eatenAt,
            from: dayOf(person, date),
            mealId,
            mealType: plan.mealType,
            to: dayOf(person, dayKey(eatenAt, zone)),
          });

          yield* add({ plan, write }, commandId);
        },
        Effect.mapError(() => notKept),
        Effect.uninterruptible
      )
    )
  );
}

/** What the pages of the kitchen ask of the server and of the outbox. */
export const layer = Layer.mergeAll(
  AskForMeals.layer,
  AskInTurn.layer,
  EatPlan.layer,
  KeepAll.layer,
  KitchenRuns.layer,
  Tell.layer
);
