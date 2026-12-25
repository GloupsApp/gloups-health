import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Router from "effect/ui/Router";

import { findPhotoLive } from "../../src/cards/FindPhoto.ts";
import * as Bench from "../kit/bench.ts";

/**
 * A phone for the cards: `session` opens the photos, and every place a card
 * goes to is written to `visited`.
 */
export const phone = ({
  session = "synthetic",
  visited = [],
}: {
  readonly session?: string | null;
  readonly visited?: unknown[];
} = {}) =>
  Layer.mergeAll(
    Bench.phone,
    findPhotoLive({
      baseUrl: "https://api.example.test",
      token: Effect.succeed(session === null ? null : Redacted.make(session)),
    }),
    Router.Push.toLayer(({ route }) =>
      Effect.sync(() => {
        visited.push(route);

        return "navigated" as const;
      })
    )
  );
