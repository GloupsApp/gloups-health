import { SavedBody } from "@gloups/client/saved";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import type { PersonId } from "@gloups/domain/Person.id";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Struct from "effect/Struct";
import * as Command from "effect/ui/Command";

import { overServices } from "#session/services/over-services";

import { ProfileDraft } from "./draft.ts";

const Args = Schema.Struct({
  said: ProfileDraft.mapFields(Struct.map(Schema.optionalKey)),
  timeZone: Schema.String,
});

/**
 * Says what they changed of their profile, or everything the first time. It
 * answers once this phone holds it: the server tells of what is written a while
 * after it took it, and until then the other screens show the goal of before.
 */
export class SaveProfile extends Command.Service<SaveProfile>()(
  "profile/SaveProfile",
  {
    args: Args,
    error: Schema.Literal("failed"),
    success: Schema.Void,
  }
) {}

/** How long to wait for it. It is saved by then, whatever the phone holds. */
const HELD_WITHIN = "10 seconds";

const untilHeld = (person: PersonId, version: number) =>
  SavedBody.changes({ person }).pipe(
    Stream.map(AsyncResult.value),
    Stream.takeUntil(Option.exists(({ cursor }) => cursor >= version)),
    Stream.runDrain,
    Effect.timeoutOption(HELD_WITHIN)
  );

export const layer = (person: PersonId) =>
  SaveProfile.toLayer(
    overServices(({ said, timeZone }: typeof Args.Type) =>
      Effect.gen(function* () {
        const api = yield* GloupsApi.Client;
        const { version } = yield* api
          .SaveProfile({ person, profile: { ...said, timeZone } })
          .pipe(Effect.catchCause(() => Effect.fail("failed" as const)));
        yield* untilHeld(person, version);
      })
    )
  );
