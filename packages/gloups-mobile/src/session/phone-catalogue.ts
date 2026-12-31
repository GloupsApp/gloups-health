import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { offlineCatalogueLive } from "#catalogue/services/OfflineCatalogue";

import { Connection } from "./services/Connection.ts";
import { KeptSession } from "./services/KeptSession.ts";

/**
 * The catalogue on this phone, which outlives a session: it stays when someone
 * signs out, and is downloaded with the session of whoever asks for it.
 */
export const phoneCatalogue = Effect.gen(function* () {
  const { origin } = yield* Connection;
  const { read } = yield* KeptSession;

  return offlineCatalogueLive({
    baseUrl: origin,
    token: read.pipe(
      Effect.map((session) => session?.token ?? null),
      Effect.orElseSucceed(() => null)
    ),
  });
}).pipe(Layer.unwrap);
