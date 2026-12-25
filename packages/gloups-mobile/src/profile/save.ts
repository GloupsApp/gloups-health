import { SavedBody } from "@gloups/client/saved";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import type { PersonId } from "@gloups/domain/Person.id";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Struct from "effect/Struct";
import * as Command from "effect/ui/Command";

import { overServices } from "#session/services/over-services";

import { ProfileDraft } from "./draft.ts";

/** What someone says of their profile: what they changed, or all of it. */
export const Said = ProfileDraft.mapFields(Struct.map(Schema.optionalKey));

const SaveArgs = Schema.Struct({ said: Said, timeZone: Schema.String });
const HoldArgs = Schema.Struct({ version: Schema.Int });

/**
 * Says what they changed of their profile, or everything the first time. It
 * answers once the server took it, with the version that made of it.
 */
export class SaveProfile extends Command.Service<SaveProfile>()(
  "profile/SaveProfile",
  { args: SaveArgs, error: Schema.Literal("failed"), success: Schema.Int }
) {}

/**
 * Ends once this phone holds that version of the profile: the server tells of
 * what is written a while after it took it, and until then the other screens
 * show the goal of before.
 */
export class HoldProfile extends Command.Service<HoldProfile>()(
  "profile/HoldProfile",
  { args: HoldArgs, success: Schema.Void }
) {}

/** A server that says nothing for this long will not. */
const ANSWERED_WITHIN = "30 seconds";

/** How long to wait for it. It is saved by then, whatever the phone holds. */
const HELD_WITHIN = "10 seconds";

const saveProfileLive = (person: PersonId) =>
  SaveProfile.toLayer(
    overServices(({ said, timeZone }: typeof SaveArgs.Type) =>
      GloupsApi.Client.use((api) =>
        api.SaveProfile({ person, profile: { ...said, timeZone } })
      ).pipe(
        Effect.map(({ version }) => version),
        // Said twice, it is the same profile: whoever waited can try again.
        Effect.timeout(ANSWERED_WITHIN),
        Effect.catchCause(() => Effect.fail("failed" as const))
      )
    )
  );

const holdProfileLive = (person: PersonId) =>
  HoldProfile.toLayer(
    overServices(({ version }: typeof HoldArgs.Type) =>
      SavedBody.changes({ person }).pipe(
        Stream.map(AsyncResult.value),
        Stream.takeUntil(Option.exists(({ cursor }) => cursor >= version)),
        Stream.runDrain,
        Effect.timeoutOption(HELD_WITHIN),
        Effect.asVoid
      )
    )
  );

export const layer = (person: PersonId) =>
  Layer.merge(saveProfileLive(person), holdProfileLive(person));
