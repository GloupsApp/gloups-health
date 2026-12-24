import { GloupsUI } from "@gloups/client/GloupsUI";
import type { PersonId } from "@gloups/domain/Person.id";
import { Sex } from "@gloups/domain/rules/nutrition";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

import { HealthStore } from "#native/services/HealthStore";
import type { PhoneSession } from "#session/services/KeptSession";
import { overServices } from "#session/services/over-services";
import { connectHealth, isHealthConnected } from "#sync/health-settings";
import { phoneZone } from "#sync/moments";

import type { ProfileDraft } from "./draft.ts";
import { exportJournalLive } from "./export.ts";
import * as HealthCommands from "./health.ts";
import * as KitchenCommands from "./kitchen.ts";
import * as LanguageCommands from "./language.ts";

/** The time, and the clock their days are cut by. */
export const PhoneMoment = Schema.Struct({
  now: Schema.Int,
  timeZone: Schema.String,
});

export const ReadMoment = Command.make("profile.readMoment", {}, () =>
  Effect.all(
    { now: Clock.currentTimeMillis, timeZone: phoneZone },
    { concurrency: "unbounded" }
  )
);

export const saveProfile = (options: {
  readonly draft: ProfileDraft;
  readonly person: PersonId;
  readonly timeZone: string;
}) =>
  GloupsUI.SaveProfile.make({
    input: {
      person: options.person,
      profile: { ...options.draft, timeZone: options.timeZone },
    },
  });

/** What Health holds of a body, each part null when it does not say. */
export const KnownBody = Schema.Struct({
  birthYear: Schema.NullOr(Schema.Finite),
  heightCm: Schema.NullOr(Schema.Finite),
  sex: Schema.NullOr(Sex),
  weightKg: Schema.NullOr(Schema.Finite),
});
export type KnownBody = typeof KnownBody.Type;

const BodyRead = Schema.Struct({
  /** Null until Health is connected. */
  body: Schema.NullOr(KnownBody),
  /** Whether this phone has a Health to connect. */
  offered: Schema.Boolean,
});

const readBody = Effect.gen(function* () {
  const health = yield* HealthStore;

  if (!(yield* health.isAvailable)) {
    return { body: null, offered: false };
  }

  return (yield* isHealthConnected)
    ? { body: yield* health.readBody, offered: false }
    : { body: null, offered: true };
});

/** What need not be asked twice, or whether to offer Health for it. */
export class ReadBody extends Command.Service<ReadBody>()("profile/ReadBody", {
  success: BodyRead,
}) {}

export const ReadBodyLive = ReadBody.toLayer(overServices(() => readBody));

/** Shows Health's sheet, which only a press may do, then reads the body. */
export class ConnectBody extends Command.Service<ConnectBody>()(
  "profile/ConnectBody",
  { success: BodyRead }
) {}

export const ConnectBodyLive = ConnectBody.toLayer(
  overServices(() =>
    Effect.flatMap(connectHealth, (granted) =>
      granted ? readBody : Effect.succeed({ body: null, offered: false })
    )
  )
);

/** What the settings of one session run. */
export const layer = (session: PhoneSession) =>
  Layer.mergeAll(
    ConnectBodyLive,
    exportJournalLive(session),
    HealthCommands.layer,
    KitchenCommands.layer(session.person),
    LanguageCommands.layer,
    ReadBodyLive
  );
