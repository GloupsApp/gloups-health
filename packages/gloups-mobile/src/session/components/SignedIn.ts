import { PersonId } from "@gloups/domain/Person.id";
import * as Schema from "effect/Schema";
import * as Component from "effect/ui/Component";

/**
 * Who is signed in, hosted over the screens that need an account. A page reads
 * their id from it to open what is saved for them:
 *
 *   reads: { app: Ambient, person: SignedIn }
 */
export const SignedIn = Component.define({
  name: "SignedIn",
  props: Schema.Struct({ person: PersonId }),
  model: Schema.Null,
  message: Schema.Never,
  shares: ({ props }) => props.person,
}).make({ init: () => null, update: ($) => $.model });
