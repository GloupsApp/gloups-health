import { SavedBody, SavedMe } from "@gloups/client/saved";
import * as Effect from "effect/Effect";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Query from "effect/ui/Query";

/** Asks for the account and the body again, once the person wants to retry. */
export const AskAgain = Command.make("session.askAgain", {}, () =>
  Effect.as(Query.invalidate(SavedMe, SavedBody), Component.noop)
);
