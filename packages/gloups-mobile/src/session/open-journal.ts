import { keptFor } from "@gloups/client/phone";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as Agents from "#agents/commands";
import { edgeClientLive } from "#agents/services/EdgeClient";
import * as Billing from "#billing/commands";
import { findPhotoLive } from "#cards/FindPhoto";
import * as Catalogue from "#catalogue/layer";
import { LogKnownLive } from "#meals/log-known";
import * as Profile from "#profile/commands";
import { behindTheScreens } from "#sync/behind";
import { untilAgreed } from "#sync/consent";

import * as Leaving from "./leaving.ts";
import { Connection } from "./services/Connection.ts";
import type { PhoneSession } from "./services/KeptSession.ts";
import { OpenJournal } from "./services/OpenJournal.ts";
import { shoppingOf } from "./shopping.ts";

/**
 * All that lives and ends with one session: what the screens read and write,
 * and what goes on behind them. Build it under a key made of the session, so
 * that the next one starts from nothing.
 */
export const openJournal = (session: PhoneSession) => {
  const { person, token } = session;
  const saved = Connection.pipe(
    Effect.map(({ open }) =>
      keptFor(person).pipe(
        Layer.provideMerge(open(session)),
        Layer.provideMerge(untilAgreed)
      )
    ),
    Layer.unwrap
  );

  return Layer.mergeAll(
    Billing.layer(person),
    Catalogue.layer,
    Leaving.layer(session),
    LogKnownLive,
    Profile.layer(session),
    Connection.pipe(
      Effect.map(({ origin }) =>
        Layer.merge(
          Agents.layer.pipe(Layer.provide(edgeClientLive({ origin, token }))),
          findPhotoLive({ baseUrl: origin, token: Effect.succeed(token) })
        )
      ),
      Layer.unwrap
    )
  ).pipe(
    Layer.provideMerge(
      behindTheScreens({ person, shopping: shoppingOf(person) })
    ),
    Layer.provideMerge(saved),
    // Under all the others, so it lets go once each of them has closed.
    Layer.provideMerge(Layer.effectDiscard(OpenJournal.use(({ hold }) => hold)))
  );
};
