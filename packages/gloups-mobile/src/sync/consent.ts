import { MaySend } from "@gloups/client/Outbox";
import type { SavedMe } from "@gloups/client/saved";
import { stateOf } from "@gloups/client/saved";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import type * as Query from "effect/ui/Query";

/** Raise this when what the person agrees to changes, so everyone is asked again. */
export const CONSENT_VERSION = 3;

/** Whether the person agreed to this version of the words, as far as the phone knows. */
export const hasAgreed = (me: Query.Result<typeof SavedMe>): boolean =>
  stateOf(me).pipe(
    Option.exists(({ consent }) => consent?.version === CONSENT_VERSION)
  );

/** Nothing written on this phone leaves it before it is known that they agreed. */
export const untilAgreed = Layer.effect(MaySend, Ref.make(false));
