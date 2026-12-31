import { newId, NotKept, Outbox } from "@gloups/client/Outbox";
import { DayId, dayOf } from "@gloups/domain/Day/Day.id";
import { EatPlanned } from "@gloups/domain/Day/EatPlanned.command";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import { CallOffBatch } from "@gloups/domain/Kitchen/CallOffBatch.command";
import { ConfirmBatch } from "@gloups/domain/Kitchen/ConfirmBatch.command";
import { StartOver } from "@gloups/domain/Kitchen/StartOver.command";
import { PersonId } from "@gloups/domain/Person.id";
import { dishOf, PlannedMeal } from "@gloups/domain/rules/planned";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

import { phoneTime } from "#sync/clock";

import {
  AskForMealsLive,
  AskInTurnLive,
  KitchenRunsLive,
  REPLY_TIMEOUT,
} from "./runs.ts";

/**
 * Tells the server what cannot wait for a network, after what the person did to
 * those days before. Once it began it goes to its end, even if the screen
 * closes.
 */
export class Tell extends Command.Service<Tell>()("plans/Tell", {
  args: {
    /** The days whose plans it changes: none for a proposal thrown away. */
    days: Schema.Array(DayId),
    said: Schema.Union([ConfirmBatch, CallOffBatch, StartOver]),
  },
  error: Schema.TaggedStruct("NotTold", {
    /** The server said no: a session is gone. Nobody answered, otherwise. */
    refused: Schema.Boolean,
  }),
  success: Schema.Void,
}) {}

const TellLive = Tell.toLayer(
  Effect.gen(function* () {
    const api = yield* GloupsApi.Client;
    const { inTurn } = yield* Outbox;

    return Effect.fnUntraced(function* ({ days, said }) {
      const commandId = yield* newId;
      const sent = Match.valueTags(said, {
        CallOffBatch: (one) => api.CallOffBatch(one, { commandId }),
        ConfirmBatch: (one) => api.ConfirmBatch(one, { commandId }),
        StartOver: (one) => api.StartOver(one, { commandId }),
      });

      yield* inTurn(days, Effect.timeout(sent, REPLY_TIMEOUT)).pipe(
        Effect.catchTag("BatchNotFound", () =>
          Effect.fail({ _tag: "NotTold" as const, refused: true })
        ),
        Effect.catchCause(() =>
          Effect.fail({ _tag: "NotTold" as const, refused: false })
        )
      );
    });
  })
);

/** A planned meal was eaten, just now, whatever day it was planned for. */
export class EatPlan extends Command.Service<EatPlan>()("plans/EatPlan", {
  args: { person: PersonId, date: Schema.String, plan: PlannedMeal },
  error: NotKept,
  success: Schema.Void,
}) {}

export const EatPlanLive = EatPlan.toLayer(
  Effect.map(Outbox, ({ add }) =>
    Effect.fnUntraced(function* ({ date, person, plan }) {
      const time = yield* phoneTime;
      const mealId = yield* newId;
      const write = EatPlanned.make({
        dish: dishOf(plan),
        eatenAt: time.now,
        from: dayOf(person, date),
        mealId,
        mealType: plan.mealType,
        to: dayOf(person, time.date),
      });

      yield* add({ plan, write });
    })
  )
);

/** What the pages of the kitchen ask of the server and of the outbox. */
export const layer = Layer.mergeAll(
  AskForMealsLive,
  AskInTurnLive,
  EatPlanLive,
  KitchenRunsLive,
  TellLive
);
