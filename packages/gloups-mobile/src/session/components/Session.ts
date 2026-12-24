import * as AppState from "@effect/ui-native/kit/AppState";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Subscription from "effect/ui/Subscription";
import * as UiSchema from "effect/ui/UiSchema";

import { ChangeHands, ReadSession, SessionRead } from "../commands.ts";
import { NotErased } from "../leaving.ts";
import { PhoneSession } from "../services/KeptSession.ts";

export const SessionState = UiSchema.TaggedEnum({
  /** The phone is locked, so nobody can say who is signed in. */
  Locked: {},
  SignedOut: {},
  SignedIn: {
    session: PhoneSession,
    /** They have just signed in, so what follows depends on their account. */
    isNew: Schema.Boolean,
    /**
     * They asked for their account to be erased. A session that then ends was
     * erased with it, even if the answer was lost and is `unheard`.
     */
    erasing: Schema.Literals(["no", "asked", "unheard"]),
  },
  /** The phone is being emptied, for `next` or for nobody. */
  Changing: { next: Schema.NullOr(PhoneSession) },
});
export type SessionState = typeof SessionState.Type;

export const SessionMessage = UiSchema.TaggedEnum({
  Read: { read: SessionRead },
  /** The person opens the app again, or asks to look again. */
  Retried: {},
  Opened: { session: PhoneSession },
  AskedToErase: {},
  EraseFailed: { why: NotErased },
  /** Nothing ended the session since: the account is still there. */
  OutlivedErasing: {},
  /** `refused` when it is the server that ended the session. */
  Left: { why: Schema.Literals(["signedOut", "erased", "refused"]) },
  Changed: {},
});

/**
 * How long a session that ends may still have been erased, once the answer was
 * lost. The next request of the app says so at once; one that ends days later
 * ends for another reason, and the meals in Health are not ours to remove.
 */
const DOUBT = "2 minutes";

const signedIn = (session: PhoneSession, isNew: boolean) =>
  SessionState.SignedIn({ erasing: "no", isNew, session });

const change = (next: PhoneSession | null, erased = false) =>
  ChangeHands.make({ erased, next }).pipe(Command.as(SessionMessage.Changed()));

/**
 * Who is signed in, for the app that chooses its screens by it. A phone with
 * no session is emptied before anything shows: an app that was closed while
 * someone left still holds what was theirs.
 */
export const Session = Component.define({
  name: "Session",
  props: Schema.Struct({ initial: SessionRead }),
  model: SessionState,
  message: SessionMessage,
  shares: {
    value: ({ model }) => model,
    receives: ["AskedToErase", "EraseFailed", "Left", "Opened", "Retried"],
  },
}).make({
  init: ($) => {
    const { locked, session } = $.props.initial;

    if (locked) {
      return $.set(SessionState.Locked());
    }

    return session === null
      ? $.set(SessionState.Changing({ next: null })).run(change(null))
      : $.set(signedIn(session, false));
  },
  update: {
    AskedToErase: ($) =>
      Predicate.isTagged($.model, "SignedIn")
        ? $.set({ ...$.model, erasing: "asked" })
        : $.model,
    Changed: ($) => {
      const { model } = $;

      if (!Predicate.isTagged(model, "Changing")) {
        return model;
      }

      return model.next === null
        ? SessionState.SignedOut()
        : signedIn(model.next, true);
    },
    EraseFailed: ($, { why }) =>
      Predicate.isTagged($.model, "SignedIn")
        ? $.set({
            ...$.model,
            erasing: why === "network" ? "unheard" : "no",
          })
        : $.model,
    // Whoever is refused says so, and the first to say it is enough.
    Left: ($, { why }) =>
      Predicate.isTagged($.model, "SignedIn")
        ? $.set(SessionState.Changing({ next: null })).run(
            change(
              null,
              why === "erased" ||
                (why === "refused" && $.model.erasing !== "no")
            )
          )
        : $.model,
    Opened: ($, { session }) =>
      Predicate.isTagged($.model, "Changing")
        ? $.model
        : $.set(SessionState.Changing({ next: session })).run(change(session)),
    OutlivedErasing: ($) =>
      Predicate.isTagged($.model, "SignedIn")
        ? $.set({ ...$.model, erasing: "no" })
        : $.model,
    Read: ($, { read: { locked, session } }) => {
      if (!Predicate.isTagged($.model, "Locked") || locked) {
        return $.model;
      }

      return session === null
        ? $.set(SessionState.Changing({ next: null })).run(change(null))
        : signedIn(session, false);
    },
    Retried: ($) =>
      Predicate.isTagged($.model, "Locked")
        ? $.run(
            ReadSession.make().pipe(
              Command.map((read) => SessionMessage.Read({ read }))
            )
          )
        : $.model,
  },
  subscriptions: ({ model }) => [
    Predicate.isTagged(model, "Locked") &&
      AppState.onChange((state) =>
        state === "active" ? SessionMessage.Retried() : undefined
      ),
    Predicate.isTagged(model, "SignedIn") &&
      model.erasing === "unheard" &&
      Subscription.make(
        "doubt",
        Stream.tick(DOUBT).pipe(
          Stream.drop(1),
          Stream.take(1),
          Stream.map(() => SessionMessage.OutlivedErasing())
        )
      ),
  ],
});
