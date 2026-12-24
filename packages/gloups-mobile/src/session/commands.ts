import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

import { forgetOriginals } from "#meals/shots";

import { AppRoute } from "../routes.ts";
import { KeptSession, PhoneSession } from "./services/KeptSession.ts";
import { overServices } from "./services/over-services.ts";
import { changeHands, startFrom } from "./services/phone-change.ts";
import { keepPolicyRead, tellOfPolicy } from "./services/policy-notice.ts";
import * as SignIn from "./sign-in.ts";

/** What the keychain said. A phone that is locked keeps it closed. */
export const SessionRead = Schema.Struct({
  locked: Schema.Boolean,
  session: Schema.NullOr(PhoneSession),
});
export type SessionRead = typeof SessionRead.Type;

export const readSession: Effect.Effect<SessionRead, never, KeptSession> =
  KeptSession.use(({ read }) => read).pipe(
    Effect.match({
      onFailure: () => ({ locked: true, session: null }),
      onSuccess: (session) => ({ locked: false, session }),
    })
  );

export class ReadSession extends Command.Service<ReadSession>()(
  "session/ReadSession",
  {
    success: SessionRead,
  }
) {}

const ReadSessionLive = ReadSession.toLayer(overServices(() => readSession));

/** Empties the phone, and hands it to `next` or to nobody. */
export class ChangeHands extends Command.Service<ChangeHands>()(
  "session/ChangeHands",
  {
    args: { erased: Schema.Boolean, next: Schema.NullOr(PhoneSession) },
    success: Schema.Void,
  }
) {}

const ChangeHandsLive = ChangeHands.toLayer(overServices(changeHands));

/** Leaves every screen for `route`, with nothing to go back to. */
export class StartFrom extends Command.Service<StartFrom>()(
  "session/StartFrom",
  {
    args: { route: AppRoute },
    success: Schema.Void,
  }
) {}

const StartFromLive = StartFrom.toLayer(
  overServices(({ route }: { readonly route: AppRoute }) => startFrom(route))
);

/** Tells whoever agreed before the privacy policy changed, once. */
export class TellOfPolicy extends Command.Service<TellOfPolicy>()(
  "session/TellOfPolicy",
  {
    args: { agreedAt: Schema.Int },
    success: Schema.Void,
  }
) {}

const TellOfPolicyLive = TellOfPolicy.toLayer(overServices(tellOfPolicy));

/** The person has just had the policy of today in front of them. */
export class KeepPolicyRead extends Command.Service<KeepPolicyRead>()(
  "session/KeepPolicyRead",
  {
    success: Schema.Void,
  }
) {}

const KeepPolicyReadLive = KeepPolicyRead.toLayer(
  overServices(() => keepPolicyRead)
);

/** What the session runs on the phone, whoever is signed in. */
export const layer = Layer.mergeAll(
  ChangeHandsLive,
  forgetOriginals,
  KeepPolicyReadLive,
  ReadSessionLive,
  SignIn.layer,
  StartFromLive,
  TellOfPolicyLive
);
