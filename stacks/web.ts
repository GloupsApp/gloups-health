import path from "node:path";

import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { Config, Effect, Option } from "effect";

import type GloupsWorker from "../packages/gloups-server/src/GloupsWorker.ts";
import {
  EU_PLACEMENT,
  routesTo,
} from "../packages/gloups-server/src/GloupsWorker.ts";
import {
  PROD_API_URL,
  PROD_WEB_URL,
} from "../packages/gloups-server/src/Settings.ts";

/**
 * `my.gloups.app`. Its own Worker hands `/api` to the API, so the session's
 * cookie stays on one site.
 */
export const GloupsMy = Effect.fn("GloupsMy")(function* deployWeb(
  api: Effect.Success<typeof GloupsWorker>
) {
  const { stage } = yield* Alchemy.Stack;
  const prod = stage === "prod";
  const local = stage.startsWith("dev");
  const social = yield* Config.String("GLOUPS_SOCIAL").pipe(
    Config.withDefault("")
  );

  const web = yield* Cloudflare.Website.EffectUI("GloupsMy", {
    assets: { runWorkerFirst: ["/api", "/api/*"] },
    env: {
      API: api,
      // Shown to people, for their assistants, whose tokens are bound to it.
      // While production's data moves, the new API's own is not the one to
      // give, and a local web knows where a local API is.
      VITE_GLOUPS_API_URL: prod
        ? PROD_API_URL
        : local
          ? ""
          : api.url.as<string>(),
      VITE_GLOUPS_SOCIAL: social,
    },
    main: "src/worker.ts",
    // Request logs keep full addresses, and OAuth puts signed requests in them.
    observability: { enabled: false },
    placement: EU_PLACEMENT,
    rootDir: path.resolve(import.meta.dirname, "../packages/gloups-web"),
    routes: yield* routesTo(PROD_WEB_URL),
    ...(local
      ? { dev: { host: "127.0.0.1", port: 3001, strictPort: true } }
      : {}),
  });

  // A preview's API is told where its web is, or it would take no cookie from
  // it and let no agent in. The other stages know, or say so themselves.
  const told = yield* Config.option(Config.NonEmptyString("GLOUPS_WEB_URL"));
  if (!prod && !local && Option.isNone(told)) {
    yield* api.bind("GLOUPS_WEB_URL", {
      bindings: [
        {
          name: "GLOUPS_WEB_URL",
          text: web.url.as<string>(),
          type: "plain_text",
        },
      ],
    });
  }

  return web;
});
