import path from "node:path";

import * as Axiom from "@alchemy.run/axiom";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as DomainCloudflare from "@alchemy.run/domain/Cloudflare";
import * as GitHub from "@alchemy.run/github";
import * as Neon from "@alchemy.run/neon";
import * as Alchemy from "alchemy";
import { adopt } from "alchemy/AdoptPolicy";
import { AlchemyContext } from "alchemy/AlchemyContext";
import * as Output from "alchemy/Output";
import * as RemovalPolicy from "alchemy/RemovalPolicy";
import { Config, Effect, Layer, Redacted } from "effect";

import GloupsWorker, {
  EU_PLACEMENT,
} from "./packages/gloups-server/src/GloupsWorker.ts";
import { PROD_API_URL } from "./packages/gloups-server/src/Settings.ts";
import {
  revenueCatProviders,
  RevenueCatWebhook,
} from "./stacks/revenuecat-webhook";
import { GloupsMy } from "./stacks/web";

const GITHUB_OWNER = "GloupsApp";
const GITHUB_REPOSITORY = "gloups-health";

/** Everything Gloups runs on, at any stage. */
export const gloups = Effect.gen(function* deployGloups() {
  const { stage } = yield* Alchemy.Stack;
  const prod = stage === "prod";

  // Adopt the existing gloups.app zone in production so custom domains and
  // redirects converge cleanly; zones retain on removal by default.
  if (prod) {
    yield* Cloudflare.Zone.Zone("GloupsZone", {
      name: "gloups.app",
    }).pipe(adopt(true));
  }

  // People's journal lives in this Worker's own classes: no deploy may drop them.
  const api = yield* GloupsWorker.pipe(RemovalPolicy.protect(prod));

  const revenueCatProjectId = yield* Config.String(
    "REVENUECAT_PROJECT_ID"
  ).pipe(Config.withDefault(""));

  if (revenueCatProjectId !== "") {
    const webhookSecret = yield* Config.Redacted(
      "REVENUECAT_WEBHOOK_SECRET"
    ).pipe(Config.withDefault(Redacted.make("")));
    yield* RevenueCatWebhook("GloupsBillingWebhook", {
      authorizationHeader: webhookSecret,
      environment: prod ? null : "sandbox",
      name: prod ? "Gloups billing" : `Gloups billing (${stage})`,
      projectId: revenueCatProjectId,
      // In production, the public address, whoever answers there: until its
      // data has moved, the new Worker's own would turn purchases away.
      url: prod
        ? `${PROD_API_URL}/billing/webhook`
        : Output.interpolate`${api.url}/billing/webhook`,
    }).pipe(adopt(prod), RemovalPolicy.retain(prod));
  }

  const web = yield* GloupsMy(api);

  const frontProps = {
    assets: {
      htmlHandling: "drop-trailing-slash" as const,
      notFoundHandling: "404-page" as const,
    },
    observability: { enabled: false },
    placement: EU_PLACEMENT,
    rootDir: path.resolve(import.meta.dirname, "packages/gloups-front"),
  };

  const front = yield* Cloudflare.Website.Astro(
    "GloupsFront",
    prod
      ? {
          ...frontProps,
          domain: {
            name: "gloups.app",
            redirects: ["www.gloups.app"],
          },
          workersDev: false,
        }
      : {
          ...frontProps,
          dev: {
            host: "127.0.0.1",
            port: 4321,
            strictPort: true,
          },
        }
  );

  const pullRequest = process.env["PULL_REQUEST"];

  if (pullRequest !== undefined && pullRequest !== "") {
    const commit = process.env["GITHUB_SHA"]?.slice(0, 7) ?? "unknown";
    yield* GitHub.Comment("preview-comment", {
      body: Output.interpolate`## Preview Deployed

| Service | URL |
| --- | --- |
| API | ${api.url} |
| Web (\`my.gloups.app\`) | ${web.url} |
| Landing (\`gloups.app\`) | ${front.url} |

Built from commit \`${commit}\`.`,
      issueNumber: Number(pullRequest),
      owner: GITHUB_OWNER,
      repository: GITHUB_REPOSITORY,
    });
  }

  return {
    apiUrl: api.url.as<string>(),
    frontUrl: front.url.as<string>(),
    webUrl: web.url.as<string>(),
  };
});

/** A local run keeps its state in `.alchemy`, so it asks for no Cloudflare account. */
const state = Layer.unwrap(
  Effect.map(AlchemyContext, ({ dev }) =>
    dev ? Alchemy.localState() : Cloudflare.state()
  )
);

/** All that a deploy has to know how to change. */
export const providers = Layer.mergeAll(
  Cloudflare.providers(),
  // Without it a deploy fails: a new view waits there for its history.
  DomainCloudflare.providers(),
  // Production's state still names the old database. A plan stops at any
  // resource whose provider is gone, even one it only has to forget.
  Neon.providers(),
  Axiom.providers(),
  GitHub.providers(),
  revenueCatProviders()
);

export default Alchemy.Stack(
  "Gloups",
  {
    providers,
    state,
  },
  gloups
);
