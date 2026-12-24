import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

import { HealthStore } from "#native/services/HealthStore";
import { overServices } from "#session/services/over-services";
import {
  connectHealth,
  HealthPreferences,
  healthPreferences,
  isHealthConnected,
  keepHealthPreferences,
} from "#sync/health-settings";

const HealthLink = Schema.Struct({
  /** Whether this phone has a Health. */
  available: Schema.Boolean,
  connected: Schema.Boolean,
  preferences: HealthPreferences,
});

/** What the phone knows of its own Health. */
export class ReadHealthLink extends Command.Service<ReadHealthLink>()(
  "profile/ReadHealthLink",
  { success: HealthLink }
) {}

export const ReadHealthLinkLive = ReadHealthLink.toLayer(
  overServices(() =>
    Effect.all(
      {
        available: HealthStore.use(({ isAvailable }) => isAvailable),
        connected: isHealthConnected,
        preferences: healthPreferences,
      },
      { concurrency: "unbounded" }
    )
  )
);

/** Shows Health's sheet, which only a press may do. Answers whether it was a yes. */
export class ConnectHealth extends Command.Service<ConnectHealth>()(
  "profile/ConnectHealth",
  { success: Schema.Boolean }
) {}

export const ConnectHealthLive = ConnectHealth.toLayer(
  overServices(() => connectHealth)
);

/** Keeps what goes from Health to Gloups, each choice after the one before. */
export class KeepHealthChoices extends Command.Service<KeepHealthChoices>()(
  "profile/KeepHealthChoices",
  {
    args: { preferences: HealthPreferences },
    mode: "queue",
    success: Schema.Void,
  }
) {}

export const KeepHealthChoicesLive = KeepHealthChoices.toLayer(
  overServices(({ preferences }: { readonly preferences: HealthPreferences }) =>
    Effect.ignore(keepHealthPreferences(preferences))
  )
);

export const layer = Layer.mergeAll(
  ReadHealthLinkLive,
  ConnectHealthLive,
  KeepHealthChoicesLive
);
